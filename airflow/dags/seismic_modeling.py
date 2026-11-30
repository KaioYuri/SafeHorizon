"""
### Declustering e previsão semanal

1. **decluster**: recalcula choques principais e réplicas no catálogo inteiro
   (Gardner–Knopoff), já que revisões e eventos novos mudam os agrupamentos.
2. **train**: validação cruzada com origem móvel entre climatologia, ETS,
   gradient boosting e Prophet. O campeão é o de menor MAE; as previsões de
   todos os modelos ficam em `ml.forecast` para comparação no dashboard.
"""

from __future__ import annotations

import logging
from datetime import date, timedelta

from airflow.sdk import Param, dag, get_current_context, task
from common import DEFAULT_ARGS, EARTHQUAKES, FORECAST, START_DATE, run_label, settings

log = logging.getLogger(__name__)


@dag(
    dag_id="seismic_modeling",
    schedule="0 4 * * 1",
    start_date=START_DATE,
    catchup=False,
    max_active_runs=1,
    default_args=DEFAULT_ARGS,
    params={
        "min_magnitude": Param(5.0, type="number", minimum=4.5, maximum=7.0),
        "since": Param("1990-01-01", type="string", format="date"),
        "horizon": Param(24, type="integer", minimum=1, maximum=120),
        "folds": Param(5, type="integer", minimum=2, maximum=10),
        "mainshocks_only": Param(True, type="boolean"),
    },
    tags=["safehorizon", "ml", "forecast"],
    doc_md=__doc__,
)
def seismic_modeling():
    @task(inlets=[EARTHQUAKES], execution_timeout=timedelta(minutes=20))
    def decluster() -> dict:
        from safehorizon import jobs

        return jobs.decluster(settings(), run_label())

    @task
    def refresh_marts() -> None:
        from safehorizon import jobs

        jobs.refresh(settings())

    @task(outlets=[FORECAST], execution_timeout=timedelta(minutes=30))
    def train() -> dict:
        from safehorizon import jobs
        from safehorizon.forecasting import TrainingConfig

        params = get_current_context()["params"]
        config = TrainingConfig(
            min_magnitude=params["min_magnitude"],
            since=date.fromisoformat(params["since"]),
            horizon=params["horizon"],
            folds=params["folds"],
            mainshocks_only=params["mainshocks_only"],
        )
        summary = jobs.train(settings(), config, run_label())
        log.info("Campeão: %s | MAE %.2f | skill vs. climatologia: %s",
                 summary["champion"], summary["champion_mae"], summary["skill_vs_climatology"])
        return summary

    decluster() >> refresh_marts() >> train()


seismic_modeling()
