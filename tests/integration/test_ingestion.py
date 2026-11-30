import shutil
from datetime import datetime, timezone

import pytest

from safehorizon import db, ingest
from safehorizon.runs import tracked_run
from usgs_csv import build_csv, event

from .conftest import MIGRATIONS

pytestmark = pytest.mark.integration


def fetch(conn, sql, *params):
    return conn.execute(sql, params or None).fetchall()


def test_migrations_are_idempotent(conn):
    assert db.migrate(conn, MIGRATIONS) == []


def test_edited_versioned_migration_is_rejected(conn, tmp_path):
    copy = tmp_path / "migrations"
    shutil.copytree(MIGRATIONS, copy)
    target = copy / "V002__ops.sql"
    target.write_text(target.read_text(encoding="utf-8") + "\n-- alteração\n", encoding="utf-8")
    with pytest.raises(db.MigrationError, match="V002"):
        db.migrate(conn, copy)


def test_merge_inserts_updates_and_ignores_stale_versions(conn, load):
    first = load([
        event("a", "2024-01-01T10:00:00.000Z", 5.0, updated="2024-01-02T00:00:00.000Z"),
        event("b", "2024-01-03T10:00:00.000Z", 6.1, place="10 km S of Hualien City, Taiwan"),
    ])
    assert (first.inserted, first.updated, first.rejected) == (2, 0, 0)

    newer = load([event("a", "2024-01-01T10:00:00.000Z", 5.3, updated="2024-02-01T00:00:00.000Z")])
    assert (newer.inserted, newer.updated) == (0, 1)

    older = load([event("a", "2024-01-01T10:00:00.000Z", 4.9, updated="2024-01-05T00:00:00.000Z")])
    assert (older.updated, older.unchanged) == (0, 1)

    rows = fetch(conn, """
        SELECT e.event_id, e.magnitude, r.name, e.depth_class, e.energy_joules
        FROM core.earthquake e JOIN core.region r USING (region_id) ORDER BY 1
    """)
    assert rows[0][:4] == ("a", 5.3, "Chile", "shallow")
    assert rows[0][4] == pytest.approx(10 ** (1.5 * 5.3 + 4.8))
    assert rows[1][2] == "Taiwan"


def test_duplicate_ids_in_one_batch_keep_latest_version(conn, load):
    stats = load([
        event("a", "2024-01-01T10:00:00.000Z", 5.0, updated="2024-01-02T00:00:00.000Z"),
        event("a", "2024-01-01T10:00:00.000Z", 5.4, updated="2024-03-02T00:00:00.000Z"),
    ])
    assert (stats.received, stats.inserted) == (1, 1)
    assert fetch(conn, "SELECT magnitude FROM core.earthquake") == [(5.4,)]


def test_reclassified_event_is_removed_and_non_earthquakes_ignored(conn, load):
    load([event("a", "2024-01-01T10:00:00.000Z", 4.6)])
    stats = load([
        event("a", "2024-01-01T10:00:00.000Z", 4.6, type="quarry blast", updated="2024-07-01T00:00:00.000Z"),
        event("b", "2024-01-02T10:00:00.000Z", 4.7, type="explosion"),
    ])
    assert (stats.removed, stats.ignored, stats.inserted) == (1, 2, 0)
    assert fetch(conn, "SELECT count(*) FROM core.earthquake") == [(0,)]


def test_invalid_rows_are_rejected_with_reason(conn, load):
    stats = load([
        event("ok", "2024-01-01T10:00:00.000Z", 5.0),
        event("lat", "2024-01-01T10:00:00.000Z", 5.0, lat=95),
        event("mag", "2024-01-01T10:00:00.000Z", ""),
        event("time", "ontem", 5.0),
    ])
    assert (stats.inserted, stats.rejected) == (1, 3)
    reasons = fetch(conn, "SELECT merge_stats->'reject_reasons' FROM raw.load_batch")[0][0]
    assert reasons == {"invalid_latitude": 1, "invalid_magnitude": 1, "invalid_time": 1}


def test_origin_change_resets_declustering(conn, load):
    load([event("a", "2024-01-01T10:00:00.000Z", 5.0), event("b", "2024-01-02T10:00:00.000Z", 5.0)])
    conn.execute("UPDATE core.earthquake SET is_mainshock = false, mainshock_id = 'x'")
    conn.commit()
    load([
        event("a", "2024-01-01T10:00:00.000Z", 5.8, updated="2024-09-01T00:00:00.000Z"),
        event("b", "2024-01-02T10:00:00.000Z", 5.0, updated="2024-09-01T00:00:00.000Z", status="reviewed"),
    ])
    assert fetch(conn, "SELECT event_id, is_mainshock, mainshock_id FROM core.earthquake ORDER BY 1") == [
        ("a", None, None),
        ("b", False, "x"),
    ]


class FakeClient:
    def __init__(self, csv_text):
        self.csv_text = csv_text
        self.updated_after = None

    def plan(self, start, end, min_magnitude, updated_after=None):
        self.updated_after = updated_after
        return [(start, end)]

    def fetch_csv(self, start, end, min_magnitude, updated_after=None):
        return self.csv_text


def test_sync_uses_and_advances_watermark(conn, load):
    load([event("a", "2024-01-01T10:00:00.000Z", 5.0, updated="2024-05-01T00:00:00.000Z")])
    client = FakeClient(build_csv([
        event("b", "2024-05-02T10:00:00.000Z", 5.1, updated="2024-05-03T12:00:00.000Z"),
    ]))
    with tracked_run(conn, "usgs_sync") as run:
        stats = ingest.sync(conn, client, run, catalog_start=datetime(1974, 1, 1).date(), min_magnitude=4.5)

    assert stats.inserted == 1
    # Sem watermark gravado, parte do maior `updated` do catálogo, com 15 min de sobra.
    assert client.updated_after == datetime(2024, 4, 30, 23, 45, tzinfo=timezone.utc)
    assert fetch(conn, "SELECT watermark FROM ops.source_watermark") == [
        (datetime(2024, 5, 3, 12, tzinfo=timezone.utc),)
    ]
    assert fetch(conn, "SELECT status, stats->>'inserted' FROM ops.pipeline_run") == [("success", "1")]


def test_sync_refuses_empty_catalog(conn):
    with pytest.raises(RuntimeError, match="backfill"), tracked_run(conn, "usgs_sync") as run:
        ingest.sync(conn, FakeClient(""), run, datetime(1974, 1, 1).date(), 4.5)
    status = fetch(conn, "SELECT status, error LIKE 'RuntimeError%%' FROM ops.pipeline_run")
    assert status == [("failed", True)]


@pytest.mark.parametrize(
    ("place", "region"),
    [
        ("199 km SSE of Vilyuchinsk, Russia", "Russia"),
        ("south of the Fiji Islands", "Fiji"),
        ("southern Mid-Atlantic Ridge", "Mid-Atlantic Ridge"),
        ("Japan region", "Japan"),
        ("10 km NE of Ridgecrest, CA", "California"),
        ("off the east coast of Honshu, Japan", "Japan"),
        ("2025 Kamchatka Peninsula, Russia Earthquake", "Russia"),
        ("2012 Wharton Basin Earthquake", "Wharton Basin"),
        ("Ridgecrest Earthquake Sequence", "Ridgecrest"),
        ("Burma (Myanmar) Earthquake", "Myanmar"),
        ("Earthquake", "Unknown"),
        ("", "Unknown"),
    ],
)
def test_parse_region(conn, place, region):
    assert conn.execute("SELECT core.parse_region(%s)", (place,)).fetchone() == (region,)
