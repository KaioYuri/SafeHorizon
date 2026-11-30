import numpy as np
import pytest

from safehorizon.analysis import gutenberg_richter, magnitude_of_completeness, poisson_probability


def test_b_value_recovers_synthetic_catalog():
    rng = np.random.default_rng(42)
    mags = 4.0 + rng.exponential(1 / np.log(10), 50_000)  # b = 1
    gr = gutenberg_richter(mags, mc=4.0, bin_width=0.0)
    assert gr.b == pytest.approx(1.0, abs=0.03)
    assert gr.n == 50_000
    assert gr.expected_count(4.0) == pytest.approx(50_000, rel=1e-6)


def test_b_value_with_binned_magnitudes():
    rng = np.random.default_rng(7)
    mags = np.round(4.45 + rng.exponential(1 / (0.8 * np.log(10)), 80_000), 1)  # b = 0.8
    gr = gutenberg_richter(mags, mc=4.5)
    assert gr.b == pytest.approx(0.8, abs=0.03)
    assert 0 < gr.b_std < 0.01


def test_magnitude_of_completeness_uses_mode_plus_correction():
    mags = [4.3] * 5 + [4.5] * 20 + [4.8] * 10 + [5.5] * 2
    assert magnitude_of_completeness(mags, correction=0.0) == pytest.approx(4.5)
    assert magnitude_of_completeness(mags) == pytest.approx(4.7)


def test_gutenberg_richter_needs_events():
    with pytest.raises(ValueError):
        gutenberg_richter([4.0], mc=4.0)


def test_poisson_probability():
    assert poisson_probability(0.1, 10) == pytest.approx(1 - np.exp(-1))
    assert poisson_probability(0.0, 50) == 0.0
