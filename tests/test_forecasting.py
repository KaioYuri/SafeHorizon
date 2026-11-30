import numpy as np
import pandas as pd
import pytest

from safehorizon.forecasting.evaluation import (
    cross_validate,
    interval_score,
    naive_scale,
    rolling_origin_folds,
)
from safehorizon.forecasting.models import Climatology, ExponentialSmoothing, GradientBoosting


@pytest.fixture
def series():
    rng = np.random.default_rng(11)
    index = pd.date_range("2000-01-01", periods=180, freq="MS")
    return pd.Series(rng.poisson(100, len(index)).astype(float), index=index)


def test_rolling_origin_folds_end_at_series_end():
    folds = rolling_origin_folds(n=120, folds=3, horizon=12, min_train=60)
    assert [(f.train_end, f.test_end) for f in folds] == [(84, 96), (96, 108), (108, 120)]


def test_rolling_origin_folds_drop_origins_without_enough_history():
    folds = rolling_origin_folds(n=80, folds=5, horizon=12, min_train=50)
    assert [f.train_end for f in folds] == [56, 68]
    with pytest.raises(ValueError):
        rolling_origin_folds(n=40, folds=2, horizon=12, min_train=60)


def test_interval_score_penalizes_misses():
    y = np.array([10.0, 10.0, 10.0])
    lower, upper = np.array([8.0, 11.0, 5.0]), np.array([12.0, 13.0, 9.0])
    # largura 4; largura 2 + 2/0,1 * 1; largura 4 + 2/0,1 * 1
    assert list(interval_score(y, lower, upper, alpha=0.1)) == [4.0, 22.0, 24.0]


def test_naive_scale():
    assert naive_scale(np.array([1.0, 3.0, 2.0])) == 1.5


@pytest.mark.parametrize("model_cls", [Climatology, ExponentialSmoothing, GradientBoosting])
def test_models_return_valid_intervals(series, model_cls):
    forecast = model_cls().fit(series).predict(18, level=0.9)
    assert len(forecast) == 18
    assert forecast.index[0] == pd.Timestamp("2015-01-01")
    assert (forecast["lower"] <= forecast["predicted"]).all()
    assert (forecast["predicted"] <= forecast["upper"]).all()
    assert (forecast["lower"] >= 0).all()
    assert forecast["predicted"].between(70, 130).all()


def test_climatology_interval_covers_poisson_noise(series):
    forecast = Climatology(window=120).fit(series).predict(12, level=0.9)
    lower, upper = forecast["lower"].iat[0], forecast["upper"].iat[0]
    assert lower == pytest.approx(84, abs=4) and upper == pytest.approx(117, abs=4)


def test_cross_validate_ranks_models_and_keeps_every_fold(series):
    factories = {"climatology": Climatology, "gradient_boosting": GradientBoosting}
    scores, backtest = cross_validate(series, factories, folds=3, horizon=12, level=0.9)

    assert list(scores["rank"]) == [1, 2]
    assert scores["mae"].is_monotonic_increasing
    assert set(backtest["model"]) == set(factories)
    assert len(backtest) == 2 * 3 * 12
    # Em ruído de Poisson puro a cobertura do intervalo de 90% fica perto do nominal.
    coverage = scores.set_index("model").loc["climatology", "coverage"]
    assert 0.75 <= coverage <= 1.0


def test_cross_validate_drops_failing_model(series):
    class Broken(Climatology):
        def fit(self, y):
            raise RuntimeError("falhou")

    scores, backtest = cross_validate(
        series, {"climatology": Climatology, "broken": Broken}, folds=2, horizon=12
    )
    assert list(scores["model"]) == ["climatology"]
    assert set(backtest["model"]) == {"climatology"}
