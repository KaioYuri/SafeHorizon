import os
from pathlib import Path

import psycopg
import pytest

from safehorizon import db, ingest
from usgs_csv import build_csv

MIGRATIONS = Path(__file__).resolve().parents[2] / "warehouse" / "migrations"
SCHEMAS = ("mart", "ml", "core", "raw", "ops")


@pytest.fixture(scope="session")
def database_url():
    url = os.getenv("SAFEHORIZON_TEST_DATABASE_URL")
    if not url:
        pytest.skip("SAFEHORIZON_TEST_DATABASE_URL não definida")
    with psycopg.connect(url, autocommit=True) as conn:
        for schema in SCHEMAS:
            conn.execute(f"DROP SCHEMA IF EXISTS {schema} CASCADE")
        db.migrate(conn, MIGRATIONS)
    return url


@pytest.fixture
def conn(database_url):
    with psycopg.connect(database_url) as connection:
        connection.execute(
            """
            TRUNCATE core.earthquake, core.region, raw.load_batch, ops.pipeline_run,
                     ops.quality_result, ops.source_watermark, ml.training_run
            RESTART IDENTITY CASCADE
            """
        )
        connection.commit()
        yield connection
        connection.rollback()


@pytest.fixture
def load(conn):
    def _load(rows):
        stats = ingest.load_csv(conn, build_csv(rows), run_id=None)
        conn.commit()
        return stats

    return _load
