"""Ingestão ELT: CSV da USGS -> raw.usgs_event (COPY) -> core.earthquake (merge em SQL).

O Python só transporta bytes e controla transações. Tipagem, deduplicação,
normalização de regiões e upsert ficam no banco (core.merge_usgs_batch).
"""

from __future__ import annotations

import logging
from dataclasses import asdict, dataclass, fields
from datetime import date, datetime, time, timedelta, timezone

import psycopg
from psycopg import sql
from psycopg.rows import dict_row

from .runs import Run
from .usgs import CSV_COLUMNS, UsgsClient, validate_header, yearly_slices

log = logging.getLogger(__name__)

SOURCE = "usgs"
_RAW_COLUMNS = list(CSV_COLUMNS.values())


@dataclass
class LoadStats:
    batches: int = 0
    received: int = 0
    inserted: int = 0
    updated: int = 0
    unchanged: int = 0
    removed: int = 0
    ignored: int = 0
    rejected: int = 0

    def __iadd__(self, other: LoadStats) -> LoadStats:
        for f in fields(self):
            setattr(self, f.name, getattr(self, f.name) + getattr(other, f.name))
        return self

    def as_dict(self) -> dict:
        return asdict(self)


def load_csv(
    conn: psycopg.Connection,
    csv_text: str,
    run_id: int | None,
    window: tuple[datetime, datetime] | None = None,
    updated_after: datetime | None = None,
) -> LoadStats:
    """Grava o CSV como um novo lote em raw e aplica o merge. Não faz commit."""
    validate_header(csv_text)
    window_start, window_end = window or (None, None)
    (batch_id,) = conn.execute(
        """
        INSERT INTO raw.load_batch (run_id, window_start, window_end, updated_after)
        VALUES (%s, %s, %s, %s)
        RETURNING batch_id
        """,
        (run_id, window_start, window_end, updated_after),
    ).fetchone()

    columns = sql.SQL(", ").join(map(sql.Identifier, _RAW_COLUMNS))
    conn.execute(
        sql.SQL("CREATE TEMP TABLE usgs_csv ({})").format(
            sql.SQL(", ").join(sql.SQL("{} text").format(sql.Identifier(c)) for c in _RAW_COLUMNS)
        )
    )
    with conn.cursor().copy("COPY usgs_csv FROM STDIN WITH (FORMAT csv, HEADER true)") as copy:
        copy.write(csv_text)
    rows = conn.execute(
        sql.SQL("INSERT INTO raw.usgs_event (batch_id, {cols}) SELECT %s, {cols} FROM usgs_csv").format(
            cols=columns
        ),
        (batch_id,),
    ).rowcount
    conn.execute("DROP TABLE usgs_csv")
    conn.execute("UPDATE raw.load_batch SET row_count = %s WHERE batch_id = %s", (rows, batch_id))

    with conn.cursor(row_factory=dict_row) as cur:
        merged = cur.execute("SELECT * FROM core.merge_usgs_batch(%s)", (batch_id,)).fetchone()
    return LoadStats(batches=1, **{k.removeprefix("rows_"): v for k, v in merged.items()})


def load_window(
    conn: psycopg.Connection,
    client: UsgsClient,
    run_id: int | None,
    start: datetime,
    end: datetime,
    min_magnitude: float,
    updated_after: datetime | None = None,
) -> LoadStats:
    stats = LoadStats()
    for window in client.plan(start, end, min_magnitude, updated_after):
        csv_text = client.fetch_csv(*window, min_magnitude, updated_after)
        if csv_text:
            stats += load_csv(conn, csv_text, run_id, window, updated_after)
    return stats


def backfill(
    conn: psycopg.Connection,
    client: UsgsClient,
    run: Run,
    start: date,
    end: date,
    min_magnitude: float,
) -> LoadStats:
    """Carga histórica ano a ano. Cada ano é uma transação: se cair no meio,
    os anos já concluídos ficam e uma nova execução apenas os confirma."""
    total = LoadStats()
    slices = yearly_slices(start, end)
    for i, (year_start, year_end) in enumerate(slices, 1):
        stats = load_window(conn, client, run.run_id, year_start, year_end, min_magnitude)
        conn.commit()
        total += stats
        run.stats.update(total.as_dict())
        log.info(
            "[%d/%d] %d: %d recebidos, %d novos, %d atualizados, %d rejeitados",
            i, len(slices), year_start.year,
            stats.received, stats.inserted, stats.updated, stats.rejected,
        )
    return total


def current_watermark(conn: psycopg.Connection) -> datetime | None:
    row = conn.execute(
        """
        SELECT coalesce(
            (SELECT watermark FROM ops.source_watermark WHERE source = %s),
            (SELECT max(updated_at) FROM core.earthquake)
        )
        """,
        (SOURCE,),
    ).fetchone()
    return row[0]


def sync(
    conn: psycopg.Connection,
    client: UsgsClient,
    run: Run,
    catalog_start: date,
    min_magnitude: float,
    overlap: timedelta = timedelta(minutes=15),
) -> LoadStats:
    """Carga incremental: tudo o que a USGS criou ou revisou desde o último watermark.

    A sobreposição cobre eventos publicados com atraso em relação ao `updated`
    que carregam; o merge descarta o que já está na versão mais recente.
    """
    watermark = current_watermark(conn)
    if watermark is None:
        raise RuntimeError("Catálogo vazio. Rode `safehorizon backfill` antes do primeiro sync.")

    updated_after = watermark - overlap
    start = datetime.combine(catalog_start, time.min, tzinfo=timezone.utc)
    end = datetime.now(timezone.utc) + timedelta(days=1)
    stats = load_window(conn, client, run.run_id, start, end, min_magnitude, updated_after)

    (new_watermark,) = conn.execute(
        """
        SELECT max(raw.to_timestamptz(e.updated))
        FROM raw.usgs_event e
        JOIN raw.load_batch b USING (batch_id)
        WHERE b.run_id = %s
        """,
        (run.run_id,),
    ).fetchone()
    if new_watermark is not None:
        conn.execute("SELECT ops.advance_watermark(%s, %s)", (SOURCE, new_watermark))
    conn.commit()

    run.stats.update(stats.as_dict())
    run.stats["updated_after"] = updated_after.isoformat()
    run.stats["watermark"] = (new_watermark or watermark).isoformat()
    log.info(
        "Sync desde %s: %d recebidos, %d novos, %d atualizados, %d removidos",
        updated_after, stats.received, stats.inserted, stats.updated, stats.removed,
    )
    return stats


def refresh_marts(conn: psycopg.Connection) -> None:
    conn.execute("SELECT mart.refresh()")
    conn.commit()


def purge_raw(conn: psycopg.Connection, keep_days: int = 30) -> int:
    (deleted,) = conn.execute(
        "SELECT raw.purge_batches(make_interval(days => %s))", (keep_days,)
    ).fetchone()
    conn.commit()
    return deleted
