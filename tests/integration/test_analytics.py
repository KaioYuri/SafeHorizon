import json
from datetime import date

import numpy as np
import pandas as pd
import psycopg
import pytest

from safehorizon import decluster, quality
from safehorizon.analysis import gutenberg_richter
from safehorizon.forecasting import TrainingConfig, training
from safehorizon.forecasting.models import Climatology, GradientBoosting
from safehorizon.runs import tracked_run
from usgs_csv import event

pytestmark = pytest.mark.integration


def query(conn, sql, filters=None, *extra):
    params = (json.dumps(filters or {}), *extra)
    with conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
        return cur.execute(sql, params).fetchall()


@pytest.fixture
def catalog(conn, load):
    chile, japan = "Off Coast, Chile", "off the east coast of Honshu, Japan"
    rows = [
        event("c1", "2020-01-10T00:00:00.000Z", 7.1, lat=-33, lon=-71, depth=25, place=chile),
        event("c2", "2020-01-11T00:00:00.000Z", 5.0, lat=-33.1, lon=-71.1, depth=30, place=chile),
        event("c3", "2020-03-05T00:00:00.000Z", 6.2, lat=-20, lon=-70, depth=110, place="Tarapaca, Chile"),
        event("j1", "2020-02-01T00:00:00.000Z", 6.0, lat=38, lon=142, depth=40, place=japan),
        event("j2", "2021-02-01T00:00:00.000Z", 4.6, lat=36, lon=141, depth=450, place="Honshu, Japan"),
        event("t1", "2021-06-01T00:00:00.000Z", 5.5, lat=-21, lon=-175, depth=320, place="Tonga"),
    ]
    load(rows)
    conn.execute("SELECT mart.refresh()")
    conn.commit()
    return rows


def test_filtered_events_is_inlined_by_the_planner(conn, catalog):
    plan = "\n".join(r[0] for r in conn.execute(
        "EXPLAIN SELECT count(*) FROM mart.filtered_events(%s::jsonb)", (json.dumps({"minMag": 6}),)
    ).fetchall())
    assert "Function Scan" not in plan
    assert "earthquake" in plan


def test_filters_combine(conn, catalog):
    chile = conn.execute("SELECT region_id FROM core.region WHERE name = 'Chile'").fetchone()[0]
    cases = [
        ({}, 6),
        ({"minMag": 6}, 3),
        ({"minMag": 5, "maxMag": 6}, 3),
        ({"regions": [chile]}, 3),
        ({"regions": [chile], "depth": ["shallow"]}, 2),
        ({"from": "2020-01-11", "to": "2020-02-01"}, 2),
        ({"depth": ["deep", "intermediate"]}, 3),
        ({"regions": []}, 6),
    ]
    for filters, expected in cases:
        (count,) = conn.execute(
            "SELECT count(*) FROM mart.filtered_events(%s::jsonb)", (json.dumps(filters),)
        ).fetchone()
        assert count == expected, filters


def test_malformed_filter_returns_nothing(conn, catalog):
    # Um filtro serializado duas vezes chega como string jsonb: deve falhar fechado.
    for bad in ('"{\\"minMag\\": 6}"', "null", "[]"):
        (count,) = conn.execute(f"SELECT count(*) FROM mart.filtered_events('{bad}'::jsonb)").fetchone()
        assert count == 0, bad


def test_overview_kpis_and_previous_period(conn, catalog):
    (kpi,) = query(conn, "SELECT * FROM mart.overview_kpis(%s::jsonb)",
                   {"from": "2021-01-01", "to": "2021-12-31"})
    assert (kpi["events"], kpi["m6_plus"], kpi["max_event_id"]) == (2, 0, "t1")
    assert (kpi["prev_events"], kpi["prev_m6_plus"]) == (4, 3)

    (everything,) = query(conn, "SELECT * FROM mart.overview_kpis(%s::jsonb)")
    assert everything["prev_events"] is None
    assert everything["max_magnitude"] == 7.1
    assert everything["energy_joules"] == pytest.approx(sum(10 ** (1.5 * e["mag"] + 4.8) for e in catalog))


def test_activity_series_fills_gaps(conn, catalog):
    rows = query(conn, "SELECT * FROM mart.activity_series(%s::jsonb, %s)",
                 {"from": "2020-01-01", "to": "2020-06-30"}, "month")
    assert [r["period"] for r in rows] == [date(2020, m, 1) for m in range(1, 7)]
    assert [r["events"] for r in rows] == [2, 1, 1, 0, 0, 0]
    assert rows[1]["change_pct"] == -50.0
    assert rows[0]["m7_plus"] == 1

    quarters = query(conn, "SELECT * FROM mart.activity_series(%s::jsonb, %s)", {}, "quarter")
    assert quarters[0]["period"] == date(2020, 1, 1)
    assert sum(r["events"] for r in quarters) == 6


def test_top_regions_rank_and_energy_share(conn, catalog):
    rows = query(conn, "SELECT * FROM mart.top_regions(%s::jsonb, %s)", {}, 2)
    assert [(r["name"], r["events"], r["rank"]) for r in rows] == [("Chile", 3, 1), ("Japan", 2, 2)]
    assert rows[0]["energy_pct"] > 90


def test_exceedance_uses_filter_window(conn, catalog):
    rows = query(conn, "SELECT * FROM mart.exceedance(%s::jsonb)",
                 {"from": "2020-01-01", "to": "2021-12-31", "minMag": 6, "maxMag": 6.5})
    by_mag = {float(r["magnitude"]): r for r in rows}
    assert min(by_mag) == 6.0
    # maxMag é ignorado: M7.1 entra na contagem de M6+
    assert by_mag[6.0]["events"] == 3
    assert by_mag[6.0]["annual_rate"] == pytest.approx(3 / (731 / 365.25))
    assert by_mag[7.0]["p_10y"] == pytest.approx(1 - np.exp(-by_mag[7.0]["annual_rate"] * 10))
    assert by_mag[8.0]["return_period_years"] is None


def test_events_page_sorts_paginates_and_validates(conn, catalog):
    rows = query(conn, "SELECT * FROM mart.events_page(%s::jsonb, %s, %s, %s, %s)",
                 {}, "magnitude", True, 2, 1)
    assert [r["event_id"] for r in rows] == ["c3", "j1"]
    assert rows[0]["total_count"] == 6
    with pytest.raises(psycopg.errors.InvalidParameterValue):
        query(conn, "SELECT * FROM mart.events_page(%s::jsonb, %s)", {}, "magnitude; DROP TABLE x")


def test_depth_breakdown_and_map(conn, catalog):
    depth = query(conn, "SELECT * FROM mart.depth_class_breakdown(%s::jsonb)")
    assert [d["depth_class"] for d in depth] == ["shallow", "intermediate", "deep"]
    assert sum(d["pct"] for d in depth) == pytest.approx(100)

    points = query(conn, "SELECT * FROM mart.map_events(%s::jsonb, %s)", {}, 2)
    assert [p["event_id"] for p in points] == ["c1", "c3"]


def test_region_catalog_view(conn, catalog):
    rows = conn.execute(
        "SELECT name, events, m6_plus FROM mart.region_catalog ORDER BY events DESC, name"
    ).fetchall()
    assert rows == [("Chile", 3, 2), ("Japan", 2, 1), ("Tonga", 1, 0)]


def test_sql_b_value_matches_reference_implementation(conn, load):
    rng = np.random.default_rng(5)
    mags = np.round(4.45 + rng.exponential(1 / np.log(10), 3000), 1)
    days = pd.date_range("2015-01-01", periods=mags.size, freq="6h")
    load([
        event(f"e{i}", f"{t:%Y-%m-%dT%H:%M:%S}.000Z", m)
        for i, (t, m) in enumerate(zip(days, mags, strict=True))
    ])

    (sql_fit,) = query(conn, "SELECT * FROM mart.gutenberg_richter(%s::jsonb)")
    reference = gutenberg_richter(mags, mc=float(sql_fit["mc"]))
    assert sql_fit["b_value"] == pytest.approx(reference.b, rel=1e-9)
    assert sql_fit["b_std"] == pytest.approx(reference.b_std, rel=1e-6)
    assert sql_fit["a_value"] == pytest.approx(reference.a, rel=1e-9)
    assert sql_fit["b_value"] == pytest.approx(1.0, abs=0.08)


def test_quality_checks_fail_on_future_events(conn, load):
    load([event("ok", "2024-01-01T00:00:00.000Z", 5.0), event("future", "2099-01-01T00:00:00.000Z", 5.0)])
    with pytest.raises(quality.QualityCheckError, match="no_future_events"):
        quality.run_checks(conn, None)
    stored = conn.execute(
        "SELECT passed FROM ops.latest_quality WHERE check_name = 'no_future_events'"
    ).fetchone()
    assert stored == (False,)


def test_monthly_counts_fill_gaps_and_skip_current_month(conn, load):
    load([
        event("a", "2023-01-15T00:00:00.000Z", 5.5),
        event("b", "2023-03-15T00:00:00.000Z", 5.5),
        event("c", "2023-03-16T00:00:00.000Z", 4.8),
        event("d", "2023-04-02T00:00:00.000Z", 6.0),
    ])
    rows = conn.execute("SELECT month, events FROM ml.monthly_counts(5.0, '2000-01-01', false)").fetchall()
    assert rows == [(date(2023, 1, 1), 1), (date(2023, 2, 1), 0), (date(2023, 3, 1), 1)]


def test_decluster_job_writes_only_changes(conn, load):
    load([
        event("main", "2024-01-01T00:00:00.000Z", 7.0, lat=10, lon=10),
        event("after", "2024-01-03T00:00:00.000Z", 5.0, lat=10.1, lon=10.1),
        event("far", "2024-01-03T00:00:00.000Z", 5.0, lat=-40, lon=100),
    ])
    with tracked_run(conn, "decluster") as run:
        first = decluster.run(conn, run)
    with tracked_run(conn, "decluster") as run:
        second = decluster.run(conn, run)

    assert (first["mainshocks"], first["rows_changed"], second["rows_changed"]) == (2, 3, 0)
    assert conn.execute(
        "SELECT event_id, is_mainshock, mainshock_id FROM core.earthquake ORDER BY 1"
    ).fetchall() == [("after", False, "main"), ("far", True, "far"), ("main", True, "main")]
    (kpi,) = query(conn, "SELECT mainshock_pct FROM mart.overview_kpis(%s::jsonb)")
    assert kpi["mainshock_pct"] == pytest.approx(200 / 3)


def test_training_publishes_scores_backtest_and_forecast(conn, load, monkeypatch):
    rng = np.random.default_rng(1)
    rows, n = [], 0
    for month in pd.date_range("2005-01-01", "2016-12-01", freq="MS"):
        for _ in range(rng.poisson(20)):
            t = month + pd.Timedelta(minutes=int(rng.integers(0, 27 * 24 * 60)))
            rows.append(event(f"s{n}", f"{t:%Y-%m-%dT%H:%M:%S}.000Z", 5.2, lat=float(rng.uniform(-60, 60)),
                              lon=float(rng.uniform(-180, 180))))
            n += 1
    load(rows)
    monkeypatch.setattr(training, "default_models",
                        lambda: {"climatology": Climatology, "gradient_boosting": GradientBoosting})

    config = TrainingConfig(min_magnitude=5.0, since=date(2000, 1, 1), mainshocks_only=False,
                            horizon=6, folds=3, cv_horizon=6)
    with tracked_run(conn, "forecast") as run:
        summary = training.train(conn, run, config)

    run_id = summary["training_run_id"]
    assert summary["champion"] in {"climatology", "gradient_boosting"}
    counts = conn.execute(
        """
        SELECT (SELECT count(*) FROM ml.model_score WHERE training_run_id = %(id)s),
               (SELECT count(*) FROM ml.backtest_prediction WHERE training_run_id = %(id)s),
               (SELECT count(*) FROM ml.forecast WHERE training_run_id = %(id)s),
               (SELECT count(*) FROM ml.training_series WHERE training_run_id = %(id)s),
               (SELECT min(month) FROM ml.forecast WHERE training_run_id = %(id)s)
        """,
        {"id": run_id},
    ).fetchone()
    assert counts == (2, 2 * 3 * 6, 2 * 6, 143, date(2016, 12, 1))
    assert conn.execute("SELECT training_run_id FROM ml.latest_run").fetchone() == (run_id,)
