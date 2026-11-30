"""Registro de cada execução do pipeline em ops.pipeline_run."""

from __future__ import annotations

import logging
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field

import psycopg
from psycopg.types.json import Jsonb

log = logging.getLogger(__name__)


@dataclass
class Run:
    run_id: int
    pipeline: str
    stats: dict = field(default_factory=dict)


@contextmanager
def tracked_run(
    conn: psycopg.Connection,
    pipeline: str,
    params: dict | None = None,
    orchestrator_run_id: str | None = None,
) -> Iterator[Run]:
    """Abre um registro 'running' e o fecha como 'success' ou 'failed'.

    O trabalho dentro do bloco controla as próprias transações; aqui só se
    garante que uma falha seja gravada mesmo depois de um rollback.
    """
    conn.rollback()
    (run_id,) = conn.execute(
        """
        INSERT INTO ops.pipeline_run (pipeline, params, orchestrator_run_id)
        VALUES (%s, %s, %s)
        RETURNING run_id
        """,
        (pipeline, Jsonb(params or {}), orchestrator_run_id),
    ).fetchone()
    conn.commit()
    run = Run(run_id, pipeline)
    log.info("Execução %s iniciada (run_id=%d)", pipeline, run_id)

    try:
        yield run
    except BaseException as exc:
        conn.rollback()
        conn.execute(
            """
            UPDATE ops.pipeline_run
            SET status = 'failed', finished_at = now(), stats = %s, error = %s
            WHERE run_id = %s
            """,
            (Jsonb(run.stats), f"{type(exc).__name__}: {exc}"[:4000], run_id),
        )
        conn.commit()
        raise
    else:
        conn.execute(
            """
            UPDATE ops.pipeline_run
            SET status = 'success', finished_at = now(), stats = %s
            WHERE run_id = %s
            """,
            (Jsonb(run.stats), run_id),
        )
        conn.commit()
        log.info("Execução %s concluída: %s", pipeline, run.stats)
