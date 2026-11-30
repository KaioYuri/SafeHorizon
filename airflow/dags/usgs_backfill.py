"""
### Carga histórica da USGS

Disparada manualmente. Gera uma task por ano (dynamic task mapping) e carrega
até três anos em paralelo. Cada ano é uma transação independente e o merge é
idempotente, então dá para reexecutar qualquer ano sem duplicar eventos.

Parâmetros: `start_year`, `end_year` (vazio = ano atual) e `min_magnitude`.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from airflow.sdk import Param, dag, get_current_context, task
from common import DEFAULT_ARGS, EARTHQUAKES, START_DATE, run_label, settings


@dag(
    dag_id="usgs_backfill",
    schedule=None,
    start_date=START_DATE,
    catchup=False,
    max_active_runs=1,
    default_args=DEFAULT_ARGS,
    params={
        "start_year": Param(1974, type="integer", minimum=1900, description="Primeiro ano"),
        "end_year": Param(None, type=["null", "integer"], description="Último ano (vazio = atual)"),
        "min_magnitude": Param(4.5, type="number", minimum=2.5, maximum=8.0),
    },
    tags=["safehorizon", "usgs", "ingestion", "backfill"],
    doc_md=__doc__,
)
def usgs_backfill():
    @task
    def migrate() -> list[str]:
        from safehorizon import jobs

        return jobs.migrate(settings())

    @task
    def plan_years() -> list[int]:
        params = get_current_context()["params"]
        current = datetime.now(timezone.utc).year
        start, end = params["start_year"], params["end_year"] or current
        if not start <= end <= current:
            raise ValueError(f"Intervalo inválido: {start}–{end} (ano atual: {current}).")
        return list(range(start, end + 1))

    @task(max_active_tis_per_dag=3, retries=5, execution_timeout=timedelta(minutes=30))
    def load_year(year: int) -> dict:
        from safehorizon import jobs

        params = get_current_context()["params"]
        today = datetime.now(timezone.utc).date()
        stats = jobs.backfill(
            settings(),
            start=date(year, 1, 1),
            end=min(date(year, 12, 31), today),
            min_magnitude=params["min_magnitude"],
            label=run_label(),
        )
        return {"year": year, **stats}

    @task(outlets=[EARTHQUAKES])
    def summarize(results: list[dict]) -> dict:
        keys = ("received", "inserted", "updated", "rejected")
        total = {k: sum(r.get(k, 0) for r in results) for k in keys}
        return {"years": len(results), **total}

    @task
    def refresh_marts() -> None:
        from safehorizon import jobs

        jobs.refresh(settings())

    @task(retries=0)
    def quality_gate() -> list[dict]:
        from safehorizon import jobs

        return jobs.check_quality(settings(), run_label())

    years = plan_years()
    migrate() >> years
    summarize(load_year.expand(year=years)) >> refresh_marts() >> quality_gate()


usgs_backfill()
