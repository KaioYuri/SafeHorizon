"""Pontos de entrada do pipeline, compartilhados pela CLI e pelas DAGs do Airflow.

Cada função abre a própria conexão e registra a execução em ops.pipeline_run,
então pode rodar isolada em qualquer worker.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any

from . import db, ingest, quality
from . import decluster as gk
from .forecasting import TrainingConfig
from .forecasting import train as train_models
from .runs import tracked_run
from .settings import Settings
from .usgs import UsgsClient


def migrate(settings: Settings) -> list[str]:
    with db.connect(settings.database_url) as conn:
        return db.migrate(conn, settings.migrations_dir)


def backfill(
    settings: Settings,
    start: date | None = None,
    end: date | None = None,
    min_magnitude: float | None = None,
    label: str | None = None,
) -> dict[str, Any]:
    start = start or settings.catalog_start
    end = end or datetime.now(timezone.utc).date()
    if end < start:
        raise ValueError(f"Período inválido: {start} > {end}.")
    min_magnitude = settings.min_magnitude if min_magnitude is None else min_magnitude
    params = {"start": start.isoformat(), "end": end.isoformat(), "min_magnitude": min_magnitude}

    with db.connect(settings.database_url) as conn, \
            tracked_run(conn, "usgs_backfill", params, label) as run:
        ingest.backfill(conn, UsgsClient(), run, start, end, min_magnitude)
        return run.stats


def sync(settings: Settings, label: str | None = None, overlap_minutes: int = 15) -> dict[str, Any]:
    params = {"min_magnitude": settings.min_magnitude, "overlap_minutes": overlap_minutes}
    with db.connect(settings.database_url) as conn, \
            tracked_run(conn, "usgs_sync", params, label) as run:
        ingest.sync(
            conn, UsgsClient(), run, settings.catalog_start, settings.min_magnitude,
            overlap=timedelta(minutes=overlap_minutes),
        )
        run.stats["raw_batches_purged"] = ingest.purge_raw(conn)
        return run.stats


def check_quality(settings: Settings, label: str | None = None) -> list[dict[str, Any]]:
    with db.connect(settings.database_url) as conn, \
            tracked_run(conn, "quality", None, label) as run:
        results = quality.run_checks(conn, run.run_id, raise_on_error=False)
        failed = [r for r in results if not r.passed]
        run.stats.update({
            "checks": len(results),
            "failed_errors": sum(r.severity == "error" for r in failed),
            "failed_warnings": sum(r.severity == "warn" for r in failed),
        })
        errors = [r for r in failed if r.severity == "error"]
        if errors:
            raise quality.QualityCheckError(errors)
        return [r.__dict__ for r in results]


def refresh(settings: Settings) -> None:
    with db.connect(settings.database_url) as conn:
        ingest.refresh_marts(conn)


def decluster(settings: Settings, label: str | None = None) -> dict[str, Any]:
    with db.connect(settings.database_url) as conn, \
            tracked_run(conn, "decluster", None, label) as run:
        return gk.run(conn, run)


def train(
    settings: Settings, config: TrainingConfig | None = None, label: str | None = None
) -> dict[str, Any]:
    config = config or TrainingConfig()
    params = {k: str(v) for k, v in config.__dict__.items()}
    with db.connect(settings.database_url) as conn, \
            tracked_run(conn, "forecast", params, label) as run:
        return train_models(conn, run, config)
