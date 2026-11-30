import numpy as np
import pytest

from safehorizon.decluster import (
    gardner_knopoff,
    haversine_km,
    window_days,
    window_distance_km,
)


def brute_force(days, lat, lon, mag):
    """Mesma regra do algoritmo, sem índices nem atalhos: O(n²)."""
    n = len(days)
    mainshock = np.arange(n)
    assigned = np.zeros(n, dtype=bool)
    for i in np.lexsort((days, -mag)):
        if assigned[i]:
            continue
        for j in range(n):
            if j == i or assigned[j]:
                continue
            close_in_time = abs(days[j] - days[i]) <= window_days(mag[i])
            close_in_space = haversine_km(lat[i], lon[i], lat[j], lon[j]) <= window_distance_km(mag[i])
            if close_in_time and close_in_space:
                mainshock[j], assigned[j] = i, True
    return mainshock, ~assigned


def test_windows_match_published_values():
    # Tabela de Gardner & Knopoff (1974): M5 ~ 40 km / 155 dias; M7 ~ 70 km / 915 dias
    assert window_distance_km(5.0) == pytest.approx(39.9, abs=1)
    assert window_days(5.0) == pytest.approx(143, abs=15)
    assert window_distance_km(7.0) == pytest.approx(70.1, abs=2)
    assert window_days(7.0) == pytest.approx(915, abs=20)


def test_haversine_known_distance():
    # Santiago -> Lima, cerca de 2460 km
    assert haversine_km(-33.45, -70.66, np.array([-12.05]), np.array([-77.04]))[0] == pytest.approx(
        2460, rel=0.01
    )


def test_aftershocks_are_assigned_to_mainshock():
    days = np.array([0.0, 1.0, 5.0, 2.0, 800.0])
    lat = np.array([0.0, 0.1, -0.1, 30.0, 0.0])
    lon = np.array([0.0, 0.1, 0.0, 30.0, 0.0])
    mag = np.array([7.0, 5.5, 5.0, 5.2, 5.0])
    result = gardner_knopoff(days, lat, lon, mag)

    # 1 e 2 são réplicas do evento 0; 3 está longe; 4 cai dentro da janela de tempo do M7
    # (~915 dias) e no mesmo lugar, então também é réplica.
    assert list(result.is_mainshock) == [True, False, False, True, False]
    assert list(result.mainshock_index) == [0, 0, 0, 3, 0]


def test_foreshock_belongs_to_larger_event():
    days = np.array([0.0, 2.0])
    mag = np.array([5.0, 6.5])
    result = gardner_knopoff(days, np.zeros(2), np.zeros(2), mag)
    assert list(result.is_mainshock) == [False, True]
    assert result.mainshock_index[0] == 1


def test_matches_brute_force_on_random_catalog():
    rng = np.random.default_rng(3)
    n = 400
    days = rng.uniform(0, 3000, n)
    lat = rng.uniform(-5, 5, n)
    lon = np.concatenate([rng.uniform(178, 180, n // 2), rng.uniform(-180, -178, n - n // 2)])
    mag = np.round(4.5 + rng.exponential(0.43, n), 1)

    expected_main, expected_flags = brute_force(days, lat, lon, mag)
    result = gardner_knopoff(days, lat, lon, mag)
    np.testing.assert_array_equal(result.is_mainshock, expected_flags)
    np.testing.assert_array_equal(result.mainshock_index, expected_main)


def test_empty_catalog():
    result = gardner_knopoff(np.array([]), np.array([]), np.array([]), np.array([]))
    assert result.n_mainshocks == 0
