"""Treino agendado: carrega a série, compara os modelos, publica as previsões."""

from __future__ import annotations

import logging
from dataclasses import asdict, dataclass
from datetime import date

import numpy as np
import pandas as pd
import psycopg
from psycopg.types.json import Jsonb

from ..runs import Run
from .evaluation import cross_validate
from .models import default_models

log = logging.getLogger(__name__)

MIN_MONTHS = 96


@dataclass(frozen=True)
class TrainingConfig:
    min_magnitude: float = 5.0
    since: date = date(1990, 1, 1)
    mainshocks_only: bool = True
    horizon: int = 24
    folds: int = 5
    cv_horizon: int = 12
    level: float = 0.9


def load_series(conn: psycopg.Connection, config: TrainingConfig) -> pd.Series:
    rows = conn.execute(
        "SELECT month, events FROM ml.monthly_counts(%s, %s, %s)",
        (config.min_magnitude, config.since, config.mainshocks_only),
    ).fetchall()
    conn.commit()
    if not rows:
        return pd.Series(dtype=float)
    index = pd.DatetimeIndex([r[0] for r in rows], freq="MS")
    return pd.Series([float(r[1]) for r in rows], index=index, name="events")


def _clean(value):
    if value is None:
        return None
    value = float(value)
    return value if np.isfinite(value) else None


def train(conn: psycopg.Connection, run: Run, config: TrainingConfig | None = None) -> dict:
    config = config or TrainingConfig()
    y = load_series(conn, config)
    if len(y) < MIN_MONTHS:
        raise ValueError(f"A série tem {len(y)} meses; são necessários pelo menos {MIN_MONTHS}.")
    log.info("Série M%.1f+ %s: %d meses (%s a %s), média %.1f/mês",
             config.min_magnitude, "declusterizada" if config.mainshocks_only else "completa",
             len(y), y.index[0].date(), y.index[-1].date(), y.mean())

    factories = default_models()
    scores, backtest = cross_validate(
        y, factories, folds=config.folds, horizon=config.cv_horizon, level=config.level
    )
    champion = scores.iloc[0]["model"]

    forecasts, params = [], {}
    for name in scores["model"]:
        model = factories[name]().fit(y)
        frame = model.predict(config.horizon, config.level)
        forecasts.append(frame.assign(model=name).rename_axis("month").reset_index())
        params[name] = model.params()
    forecast = pd.concat(forecasts, ignore_index=True)

    with conn.transaction():
        (training_run_id,) = conn.execute(
            """
            INSERT INTO ml.training_run (
                pipeline_run_id, min_magnitude, mainshocks_only, series_start, series_end,
                horizon_months, cv_folds, cv_horizon, interval_level, champion
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING training_run_id
            """,
            (run.run_id, config.min_magnitude, config.mainshocks_only, y.index[0].date(),
             y.index[-1].date(), config.horizon, int(backtest["fold"].max()), config.cv_horizon,
             config.level, champion),
        ).fetchone()

        with conn.cursor() as cur:
            cur.executemany(
                """
                INSERT INTO ml.model_score (training_run_id, model, rank, mae, rmse, mase,
                                            coverage, interval_score, fit_seconds, params)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                [(training_run_id, r.model, int(r.rank), r.mae, r.rmse, _clean(r.mase),
                  _clean(r.coverage), _clean(r.interval_score), _clean(r.fit_seconds),
                  Jsonb(params.get(r.model, {})))
                 for r in scores.itertuples()],
            )
            cur.executemany(
                "INSERT INTO ml.training_series (training_run_id, month, actual) VALUES (%s, %s, %s)",
                [(training_run_id, m.date(), int(v)) for m, v in y.items()],
            )
            cur.executemany(
                """
                INSERT INTO ml.backtest_prediction (training_run_id, model, fold, month, actual,
                                                    predicted, lower, upper)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                """,
                [(training_run_id, r.model, int(r.fold), r.month.date(), r.actual, r.predicted,
                  _clean(r.lower), _clean(r.upper)) for r in backtest.itertuples()],
            )
            cur.executemany(
                """
                INSERT INTO ml.forecast (training_run_id, model, month, predicted, lower, upper)
                VALUES (%s, %s, %s, %s, %s, %s)
                """,
                [(training_run_id, r.model, r.month.date(), r.predicted, _clean(r.lower),
                  _clean(r.upper)) for r in forecast.itertuples()],
            )

    best = scores.iloc[0]
    baseline = scores.loc[scores["model"] == "climatology"]
    skill = (
        1 - best["mae"] / baseline["mae"].iat[0]
        if not baseline.empty and baseline["mae"].iat[0] > 0 else None
    )
    summary = {
        "training_run_id": training_run_id,
        "champion": champion,
        "champion_mae": round(float(best["mae"]), 3),
        "skill_vs_climatology": None if skill is None else round(float(skill), 4),
        "months": len(y),
        "models": list(scores["model"]),
        "config": {k: str(v) if isinstance(v, date) else v for k, v in asdict(config).items()},
    }
    run.stats.update(summary)
    log.info("Campeão: %s (MAE %.2f). Previsão de %d meses publicada (training_run_id=%d).",
             champion, best["mae"], config.horizon, training_run_id)
    return summary
