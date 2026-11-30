"""Definições compartilhadas pelas DAGs do SafeHorizon."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from airflow.sdk import Asset, get_current_context

START_DATE = datetime(2026, 1, 1, tzinfo=timezone.utc)

DEFAULT_ARGS = {
    "owner": "data-eng",
    "retries": 3,
    "retry_delay": timedelta(minutes=5),
}

# Linhagem: as DAGs que escrevem nessas tabelas as declaram como outlets.
EARTHQUAKES = Asset(
    name="core.earthquake",
    uri="postgres://postgres:5432/safehorizon/core/earthquake",
    group="warehouse",
)
FORECAST = Asset(
    name="ml.forecast",
    uri="postgres://postgres:5432/safehorizon/ml/forecast",
    group="warehouse",
)


def settings():
    from safehorizon.settings import Settings

    return Settings.from_env()


def run_label() -> str:
    """Identifica a execução do Airflow em ops.pipeline_run."""
    context = get_current_context()
    return f"airflow:{context['ti'].dag_id}:{context['run_id']}"
