"""Conexão com o PostgreSQL e aplicação das migrações do warehouse.

As migrações seguem a convenção do Flyway:
  V001__descricao.sql  versionada, aplicada uma única vez, em ordem
  R__descricao.sql     repetível, reaplicada sempre que o conteúdo muda
"""

from __future__ import annotations

import hashlib
import logging
import re
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

import psycopg

log = logging.getLogger(__name__)

_FILENAME = re.compile(r"^(?:V(?P<version>\d+)|R)__(?P<name>\w+)\.sql$")
# Chave arbitrária do advisory lock que serializa migrações concorrentes.
_MIGRATION_LOCK = 7_314_002


@contextmanager
def connect(database_url: str, **kwargs) -> Iterator[psycopg.Connection]:
    conn = psycopg.connect(database_url, application_name="safehorizon", **kwargs)
    try:
        yield conn
    finally:
        conn.close()


@dataclass(frozen=True)
class Migration:
    script: str
    version: int | None
    sql: str

    @property
    def repeatable(self) -> bool:
        return self.version is None

    @property
    def checksum(self) -> str:
        normalized = self.sql.replace("\r\n", "\n").strip()
        return hashlib.sha256(normalized.encode()).hexdigest()


class MigrationError(RuntimeError):
    pass


def discover(directory: Path) -> list[Migration]:
    if not directory.is_dir():
        raise MigrationError(f"Diretório de migrações não encontrado: {directory}")
    versioned, repeatable = [], []
    for path in sorted(directory.glob("*.sql")):
        match = _FILENAME.match(path.name)
        if not match:
            raise MigrationError(f"Nome de migração fora do padrão: {path.name}")
        version = int(match["version"]) if match["version"] else None
        migration = Migration(path.name, version, path.read_text(encoding="utf-8"))
        (repeatable if version is None else versioned).append(migration)

    versions = [m.version for m in versioned]
    if len(versions) != len(set(versions)):
        raise MigrationError("Há duas migrações com a mesma versão.")
    versioned.sort(key=lambda m: m.version)
    return versioned + repeatable


_HISTORY_DDL = """
CREATE SCHEMA IF NOT EXISTS ops;
CREATE TABLE IF NOT EXISTS ops.schema_migration (
    script       text PRIMARY KEY,
    version      integer UNIQUE,
    checksum     text        NOT NULL,
    applied_at   timestamptz NOT NULL DEFAULT now(),
    execution_ms integer     NOT NULL
);
"""


def migrate(conn: psycopg.Connection, directory: Path) -> list[str]:
    """Aplica as migrações pendentes e devolve os scripts executados."""
    migrations = discover(directory)
    applied: list[str] = []

    conn.rollback()
    previous_autocommit = conn.autocommit
    conn.autocommit = True
    try:
        conn.execute("SELECT pg_advisory_lock(%s)", (_MIGRATION_LOCK,))
        try:
            applied = _apply(conn, migrations)
        finally:
            conn.execute("SELECT pg_advisory_unlock(%s)", (_MIGRATION_LOCK,))
    finally:
        conn.autocommit = previous_autocommit

    if not applied:
        log.info("Banco já está na versão mais recente.")
    return applied


def _apply(conn: psycopg.Connection, migrations: list[Migration]) -> list[str]:
    with conn.transaction():
        conn.execute(_HISTORY_DDL)
    history = dict(conn.execute("SELECT script, checksum FROM ops.schema_migration").fetchall())

    applied = []
    for m in migrations:
        previous = history.get(m.script)
        if previous == m.checksum:
            continue
        if previous is not None and not m.repeatable:
            raise MigrationError(
                f"{m.script} já foi aplicada e o arquivo mudou depois disso. "
                "Crie uma nova migração em vez de editar uma existente."
            )
        started = time.perf_counter()
        with conn.transaction():
            conn.execute(m.sql)
            conn.execute(
                """
                INSERT INTO ops.schema_migration (script, version, checksum, execution_ms)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT (script) DO UPDATE
                    SET checksum = EXCLUDED.checksum,
                        applied_at = now(),
                        execution_ms = EXCLUDED.execution_ms
                """,
                (m.script, m.version, m.checksum, int((time.perf_counter() - started) * 1000)),
            )
        log.info("Migração aplicada: %s", m.script)
        applied.append(m.script)
    return applied
