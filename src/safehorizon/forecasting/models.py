"""Modelos para a contagem mensal de terremotos.

Todos recebem a série mensal (pd.Series com índice mensal) e devolvem previsão
pontual e intervalo. Os modelos que trabalham em log1p devolvem a mediana
prevista, que é o ponto ótimo para o MAE usado na seleção do campeão.
"""

from __future__ import annotations

import logging
import warnings
from abc import ABC, abstractmethod
from collections.abc import Callable

import numpy as np
import pandas as pd
from scipy import stats

log = logging.getLogger(__name__)


def future_index(y: pd.Series, horizon: int) -> pd.DatetimeIndex:
    return pd.date_range(y.index[-1] + pd.offsets.MonthBegin(1), periods=horizon, freq="MS")


def _frame(index: pd.DatetimeIndex, predicted, lower, upper) -> pd.DataFrame:
    out = pd.DataFrame(
        {"predicted": predicted, "lower": lower, "upper": upper}, index=index, dtype=float
    )
    out = out.clip(lower=0)
    out["lower"] = np.minimum(out["lower"], out["predicted"])
    out["upper"] = np.maximum(out["upper"], out["predicted"])
    return out


class Forecaster(ABC):
    name: str

    @abstractmethod
    def fit(self, y: pd.Series) -> Forecaster: ...

    @abstractmethod
    def predict(self, horizon: int, level: float = 0.9) -> pd.DataFrame: ...

    def params(self) -> dict:
        return {}


class Climatology(Forecaster):
    """Média dos últimos `window` meses, com intervalo binomial negativo.

    É o baseline: qualquer modelo que não supere a média histórica não está
    aprendendo nada de útil sobre a série.
    """

    name = "climatology"

    def __init__(self, window: int = 60):
        self.window = window

    def fit(self, y: pd.Series) -> Climatology:
        recent = y.iloc[-self.window:].to_numpy(dtype=float)
        self.mean_ = float(recent.mean())
        self.var_ = float(recent.var(ddof=1)) if recent.size > 1 else self.mean_
        self.last_ = y.index[-1]
        self.y_ = y
        return self

    def predict(self, horizon: int, level: float = 0.9) -> pd.DataFrame:
        alpha = 1 - level
        mu, var = self.mean_, self.var_
        if var > mu > 0:
            # Momentos: var = mu + mu²/r
            r = mu**2 / (var - mu)
            dist = stats.nbinom(r, r / (r + mu))
        else:
            dist = stats.poisson(max(mu, 1e-9))
        lower, upper = dist.ppf(alpha / 2), dist.ppf(1 - alpha / 2)
        index = future_index(self.y_, horizon)
        return _frame(index, np.full(horizon, mu), np.full(horizon, lower), np.full(horizon, upper))

    def params(self) -> dict:
        return {"window": self.window}


class ExponentialSmoothing(Forecaster):
    """ETS(A,Ad,N) sobre log1p: nível e tendência amortecida, sem sazonalidade."""

    name = "ets"

    def fit(self, y: pd.Series) -> ExponentialSmoothing:
        from statsmodels.tsa.exponential_smoothing.ets import ETSModel

        self.y_ = y
        z = pd.Series(np.log1p(y.to_numpy(dtype=float)), index=pd.DatetimeIndex(y.index, freq="MS"))
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            model = ETSModel(z, error="add", trend="add", damped_trend=True)
            self.result_ = model.fit(disp=False, maxiter=2000)
        return self

    def predict(self, horizon: int, level: float = 0.9) -> pd.DataFrame:
        n = len(self.y_)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            frame = self.result_.get_prediction(start=n, end=n + horizon - 1).summary_frame(
                alpha=1 - level
            )
        return _frame(
            future_index(self.y_, horizon),
            np.expm1(frame["mean"].to_numpy()),
            np.expm1(frame["pi_lower"].to_numpy()),
            np.expm1(frame["pi_upper"].to_numpy()),
        )

    def params(self) -> dict:
        names = getattr(self.result_.model, "param_names", None) or []
        values = np.asarray(self.result_.params, dtype=float)
        return {name: round(float(v), 6) for name, v in zip(names, values, strict=False)}


class ProphetForecaster(Forecaster):
    """Prophet sobre log1p, sem sazonalidades (não há sazonalidade física conhecida)."""

    name = "prophet"

    def __init__(self, changepoint_prior_scale: float = 0.05):
        self.changepoint_prior_scale = changepoint_prior_scale

    def fit(self, y: pd.Series) -> ProphetForecaster:
        for name in ("cmdstanpy", "prophet"):
            logging.getLogger(name).setLevel(logging.WARNING)
        self.y_ = y
        self.level_ = None
        self.history_ = pd.DataFrame({"ds": y.index, "y": np.log1p(y.to_numpy(dtype=float))})
        return self

    def predict(self, horizon: int, level: float = 0.9) -> pd.DataFrame:
        from prophet import Prophet

        # O intervalo do Prophet é definido no construtor, então o ajuste
        # acontece aqui, uma vez por nível pedido.
        if self.level_ != level:
            self.model_ = Prophet(
                yearly_seasonality=False,
                weekly_seasonality=False,
                daily_seasonality=False,
                changepoint_prior_scale=self.changepoint_prior_scale,
                interval_width=level,
            ).fit(self.history_)
            self.level_ = level
        index = future_index(self.y_, horizon)
        pred = self.model_.predict(pd.DataFrame({"ds": index}))
        return _frame(
            index,
            np.expm1(pred["yhat"].to_numpy()),
            np.expm1(pred["yhat_lower"].to_numpy()),
            np.expm1(pred["yhat_upper"].to_numpy()),
        )

    def params(self) -> dict:
        return {"changepoint_prior_scale": self.changepoint_prior_scale}


class GradientBoosting(Forecaster):
    """Gradient boosting com defasagens e médias móveis, previsão recursiva.

    Três modelos: mediana (perda absoluta) e os dois quantis do intervalo.
    """

    name = "gradient_boosting"
    lags = (1, 2, 3, 6, 12)
    rolling = (3, 12)

    def __init__(self, random_state: int = 0):
        self.random_state = random_state

    @property
    def min_history(self) -> int:
        return max(max(self.lags), max(self.rolling))

    def _features(self, history: np.ndarray) -> np.ndarray:
        row = [history[-lag] for lag in self.lags]
        row += [history[-w:].mean() for w in self.rolling]
        return np.asarray(row)

    def _design(self, z: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        X = [self._features(z[:t]) for t in range(self.min_history, len(z))]
        return np.asarray(X), z[self.min_history:]

    def _model(self, **kwargs):
        from sklearn.ensemble import HistGradientBoostingRegressor

        return HistGradientBoostingRegressor(
            max_iter=300, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=10,
            l2_regularization=1.0, random_state=self.random_state, **kwargs,
        )

    def fit(self, y: pd.Series) -> GradientBoosting:
        self.y_ = y
        self.z_ = np.log1p(y.to_numpy(dtype=float))
        if len(self.z_) <= self.min_history + 24:
            raise ValueError("Série curta demais para o gradient boosting.")
        self.X_, self.target_ = self._design(self.z_)
        self.median_ = self._model(loss="absolute_error").fit(self.X_, self.target_)
        self.level_ = None
        return self

    def predict(self, horizon: int, level: float = 0.9) -> pd.DataFrame:
        alpha = 1 - level
        if self.level_ != level:
            self.lower_ = self._model(loss="quantile", quantile=alpha / 2).fit(self.X_, self.target_)
            self.upper_ = self._model(loss="quantile", quantile=1 - alpha / 2).fit(self.X_, self.target_)
            self.level_ = level

        history = list(self.z_)
        rows = []
        for _ in range(horizon):
            x = self._features(np.asarray(history)).reshape(1, -1)
            mid = float(self.median_.predict(x)[0])
            rows.append((mid, float(self.lower_.predict(x)[0]), float(self.upper_.predict(x)[0])))
            history.append(mid)
        mid, lo, hi = (np.expm1(np.asarray(col)) for col in zip(*rows, strict=True))
        return _frame(future_index(self.y_, horizon), mid, lo, hi)

    def params(self) -> dict:
        return {"lags": list(self.lags), "rolling": list(self.rolling), "loss": "absolute_error"}


def prophet_available() -> bool:
    """O import pode funcionar sem o backend Stan; só o construtor revela isso."""
    try:
        from prophet import Prophet

        Prophet()
    except Exception:
        return False
    return True


def default_models() -> dict[str, Callable[[], Forecaster]]:
    """Fábricas dos modelos avaliados. Prophet entra só se estiver instalado."""
    factories: dict[str, Callable[[], Forecaster]] = {
        Climatology.name: Climatology,
        ExponentialSmoothing.name: ExponentialSmoothing,
        GradientBoosting.name: GradientBoosting,
    }
    if prophet_available():
        factories[ProphetForecaster.name] = ProphetForecaster
    else:
        log.warning("Prophet indisponível (pacote ou backend Stan ausente); o modelo fica de fora.")
    return factories
