"""
### Ingestão incremental da USGS

Roda de hora em hora. Busca na API FDSN tudo o que foi criado **ou revisado**
desde o último watermark (campo `updated` da USGS), carrega em `raw` via COPY e
aplica o merge idempotente em `core.earthquake`.

`sync` → `refresh_marts` → `quality_gate`

O quality gate roda por último: uma falha de severidade *error* deixa a
execução vermelha, mas os dados já carregados continuam visíveis no dashboard
com o problema registrado em `ops.quality_result`.
"""

from __future__ import annotations

from datetime import timedelta

from airflow.sdk import dag, task
from common import DEFAULT_ARGS, EARTHQUAKES, START_DATE, run_label, settings


@dag(
    dag_id="usgs_ingest",
    schedule="15 * * * *",
    start_date=START_DATE,
    catchup=False,
    max_active_runs=1,
    dagrun_timeout=timedelta(minutes=45),
    default_args=DEFAULT_ARGS,
    tags=["safehorizon", "usgs", "ingestion"],
    doc_md=__doc__,
)
def usgs_ingest():
    @task(execution_timeout=timedelta(minutes=5))
    def migrate() -> list[str]:
        from safehorizon import jobs

        return jobs.migrate(settings())

    @task(outlets=[EARTHQUAKES], execution_timeout=timedelta(minutes=20))
    def sync() -> dict:
        from safehorizon import jobs

        return jobs.sync(settings(), run_label())

    @task(execution_timeout=timedelta(minutes=10))
    def refresh_marts() -> None:
        from safehorizon import jobs

        jobs.refresh(settings())

    @task(retries=0, execution_timeout=timedelta(minutes=5))
    def quality_gate() -> list[dict]:
        from safehorizon import jobs

        return jobs.check_quality(settings(), run_label())

    migrate() >> sync() >> refresh_marts() >> quality_gate()


usgs_ingest()
