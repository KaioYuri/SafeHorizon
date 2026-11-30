"""Verificações de qualidade de dados (definidas em SQL, em ops.run_quality_checks)."""

from __future__ import annotations

import logging
from dataclasses import dataclass

import psycopg
from psycopg.rows import class_row

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class CheckResult:
    check_name: str
    severity: str
    passed: bool
    observed: float | None
    threshold: float | None
    details: str | None


class QualityCheckError(RuntimeError):
    def __init__(self, failures: list[CheckResult]):
        self.failures = failures
        names = ", ".join(f"{f.check_name}={f.observed}" for f in failures)
        super().__init__(f"Verificações de qualidade falharam: {names}")


def run_checks(
    conn: psycopg.Connection, run_id: int | None, raise_on_error: bool = True
) -> list[CheckResult]:
    """Executa e grava as verificações. Falhas 'error' viram exceção depois do commit,
    para que o resultado fique registrado mesmo quando o pipeline para."""
    with conn.cursor(row_factory=class_row(CheckResult)) as cur:
        results = cur.execute(
            """
            SELECT check_name, severity, passed, observed, threshold, details
            FROM ops.run_quality_checks(%s)
            ORDER BY severity, check_name
            """,
            (run_id,),
        ).fetchall()
    conn.commit()

    for r in results:
        level = logging.INFO if r.passed else (logging.ERROR if r.severity == "error" else logging.WARNING)
        log.log(level, "%-24s %-5s observado=%s limite=%s", r.check_name,
                "ok" if r.passed else r.severity.upper(), r.observed, r.threshold)

    failures = [r for r in results if r.severity == "error" and not r.passed]
    if failures and raise_on_error:
        raise QualityCheckError(failures)
    return results
