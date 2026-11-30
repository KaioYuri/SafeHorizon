"""Validação cruzada com origem móvel (rolling origin) e métricas de previsão.

Cada dobra treina com tudo o que vem antes da origem e prevê os `horizon`
meses seguintes, como aconteceria em produção. Nada do futuro vaza para o treino.
"""

from __future__ import annotations

import logging
import time
from collections.abc import Callable
from dataclasses import dataclass

import numpy as np
import pandas as pd

from .models import Forecaster

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Fold:
    number: int
    train_end: int  # exclusivo
    test_end: int  # exclusivo


def rolling_origin_folds(n: int, folds: int, horizon: int, min_train: int) -> list[Fold]:
    """Origens espaçadas de `horizon` meses, terminando no fim da série."""
    out = []
    for k in range(folds, 0, -1):
        train_end = n - k * horizon
        if train_end < min_train:
            continue
        out.append(Fold(len(out) + 1, train_end, train_end + horizon))
    if not out:
        raise ValueError(
            f"Série com {n} meses não comporta nenhuma dobra "
            f"(mínimo de treino {min_train}, horizonte {horizon})."
        )
    return out


def interval_score(y: np.ndarray, lower: np.ndarray, upper: np.ndarray, alpha: float) -> np.ndarray:
    """Interval score de Gneiting & Raftery (2007): largura + penalidade por ficar fora."""
    below = (lower - y) * (y < lower)
    above = (y - upper) * (y > upper)
    return (upper - lower) + (2 / alpha) * (below + above)


def score(
    actual: np.ndarray,
    predicted: np.ndarray,
    lower: np.ndarray,
    upper: np.ndarray,
    level: float,
    scale: np.ndarray,
) -> dict:
    """`scale` é o denominador do MASE de cada ponto (o da dobra a que ele pertence)."""
    err = actual - predicted
    valid = scale > 0
    return {
        "mae": float(np.mean(np.abs(err))),
        "rmse": float(np.sqrt(np.mean(err**2))),
        "mase": float(np.mean(np.abs(err[valid]) / scale[valid])) if valid.any() else None,
        "coverage": float(np.mean((actual >= lower) & (actual <= upper))),
        "interval_score": float(np.mean(interval_score(actual, lower, upper, 1 - level))),
    }


def naive_scale(y: np.ndarray) -> float:
    """Denominador do MASE: erro médio do passeio aleatório dentro do treino."""
    return float(np.mean(np.abs(np.diff(y)))) if y.size > 1 else 0.0


def cross_validate(
    y: pd.Series,
    factories: dict[str, Callable[[], Forecaster]],
    folds: int = 5,
    horizon: int = 12,
    level: float = 0.9,
    min_train: int = 60,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Devolve (placar por modelo ordenado pelo MAE, previsões de cada dobra)."""
    plan = rolling_origin_folds(len(y), folds, horizon, min_train)
    values = y.to_numpy(dtype=float)
    predictions = []
    timings: dict[str, float] = {}

    for name, factory in factories.items():
        started = time.perf_counter()
        for fold in plan:
            train = y.iloc[: fold.train_end]
            test = y.iloc[fold.train_end : fold.test_end]
            try:
                forecast = factory().fit(train).predict(len(test), level)
            except Exception:
                log.exception("Modelo %s falhou na dobra %d; ele sai da disputa.", name, fold.number)
                predictions = [p for p in predictions if p["model"].iat[0] != name]
                break
            predictions.append(pd.DataFrame({
                "model": name,
                "fold": fold.number,
                "month": test.index,
                "actual": test.to_numpy(dtype=float),
                "predicted": forecast["predicted"].to_numpy(),
                "lower": forecast["lower"].to_numpy(),
                "upper": forecast["upper"].to_numpy(),
                "scale": naive_scale(values[: fold.train_end]),
            }))
        else:
            timings[name] = (time.perf_counter() - started) / len(plan)

    if not predictions:
        raise RuntimeError("Nenhum modelo concluiu a validação cruzada.")
    backtest = pd.concat(predictions, ignore_index=True)

    rows = []
    for name, group in backtest.groupby("model", sort=False):
        metrics = score(
            group["actual"].to_numpy(), group["predicted"].to_numpy(),
            group["lower"].to_numpy(), group["upper"].to_numpy(),
            level, group["scale"].to_numpy(),
        )
        rows.append({"model": name, **metrics, "fit_seconds": timings.get(name)})

    scores = pd.DataFrame(rows).sort_values(["mae", "rmse"], ignore_index=True)
    scores.insert(1, "rank", np.arange(1, len(scores) + 1))
    for _, r in scores.iterrows():
        log.info("%-18s MAE=%.2f RMSE=%.2f MASE=%.3f cobertura=%.0f%%",
                 r["model"], r["mae"], r["rmse"], r["mase"] or float("nan"), 100 * r["coverage"])
    return scores, backtest.drop(columns="scale")
