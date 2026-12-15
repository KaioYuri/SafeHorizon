"""Declustering de Gardner & Knopoff (1974).

Separa choques principais de réplicas e precursores. Partindo do evento de
maior magnitude, todo evento menor dentro de uma janela de tempo T(M) e de
distância L(M) passa a pertencer ao agrupamento dele. A estatística de Poisson
e o modelo de previsão pressupõem eventos independentes, por isso usam só os
choques principais.

Janelas na parametrização usual (van Stiphout et al., 2012, CORSSA):
    L(M) = 10^(0,1238·M + 0,983) km
    T(M) = 10^(0,032·M + 2,7389) dias,  se M >= 6,5
           10^(0,5409·M − 0,547) dias,  caso contrário
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass

import numpy as np
import psycopg

from .runs import Run

log = logging.getLogger(__name__)

EARTH_RADIUS_KM = 6371.0
KM_PER_DEGREE = np.pi * EARTH_RADIUS_KM / 180

# Um UPDATE em core.earthquake guarda memória por linha até o fim do comando:
# no compute mínimo do Neon (0,25 CU, ~1 GB), ~100 mil linhas de uma vez
# estouram a memória. Lotes deste tamanho ficam com folga de sobra.
UPDATE_BATCH_ROWS = 20_000


def window_distance_km(magnitude: np.ndarray | float) -> np.ndarray:
    return 10 ** (0.1238 * np.asarray(magnitude) + 0.983)


def window_days(magnitude: np.ndarray | float) -> np.ndarray:
    m = np.asarray(magnitude, dtype=float)
    return np.where(m >= 6.5, 10 ** (0.032 * m + 2.7389), 10 ** (0.5409 * m - 0.547))


def haversine_km(lat1: float, lon1: float, lat2: np.ndarray, lon2: np.ndarray) -> np.ndarray:
    p1, p2 = np.radians(lat1), np.radians(lat2)
    dphi = p2 - p1
    dlmb = np.radians(lon2 - lon1)
    a = np.sin(dphi / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dlmb / 2) ** 2
    return 2 * EARTH_RADIUS_KM * np.arcsin(np.sqrt(np.clip(a, 0, 1)))


@dataclass(frozen=True)
class DeclusterResult:
    mainshock_index: np.ndarray  # índice do choque principal de cada evento
    is_mainshock: np.ndarray

    @property
    def n_mainshocks(self) -> int:
        return int(self.is_mainshock.sum())


def gardner_knopoff(
    days: np.ndarray, latitude: np.ndarray, longitude: np.ndarray, magnitude: np.ndarray
) -> DeclusterResult:
    """`days` é o tempo de cada evento em dias (qualquer origem)."""
    days = np.asarray(days, dtype=float)
    lat = np.asarray(latitude, dtype=float)
    lon = np.asarray(longitude, dtype=float)
    mag = np.asarray(magnitude, dtype=float)
    n = days.size
    if not (lat.size == lon.size == mag.size == n):
        raise ValueError("Vetores de entrada com tamanhos diferentes.")

    t_window = window_days(mag)
    d_window = window_distance_km(mag)
    mainshock = np.arange(n)
    assigned = np.zeros(n, dtype=bool)
    if n == 0:
        return DeclusterResult(mainshock_index=mainshock, is_mainshock=~assigned)

    # Faixas de latitude mais largas que a maior janela de distância: os
    # vizinhos de um evento estão sempre na própria faixa ou nas adjacentes.
    band_deg = max(float(d_window.max()) / KM_PER_DEGREE, 1.0)
    band = np.floor((lat + 90) / band_deg).astype(int)
    bands: dict[int, tuple[np.ndarray, np.ndarray]] = {}
    for b in np.unique(band):
        members = np.flatnonzero(band == b)
        members = members[np.argsort(days[members], kind="stable")]
        bands[int(b)] = (members, days[members])

    # Do maior para o menor; em empate de magnitude, o mais antigo primeiro.
    for i in np.lexsort((days, -mag)):
        if assigned[i]:
            continue
        t0, t1 = days[i] - t_window[i], days[i] + t_window[i]
        parts = []
        for b in (band[i] - 1, band[i], band[i] + 1):
            if b in bands:
                members, member_days = bands[b]
                lo = np.searchsorted(member_days, t0, side="left")
                hi = np.searchsorted(member_days, t1, side="right")
                parts.append(members[lo:hi])
        candidates = np.concatenate(parts)
        candidates = candidates[~assigned[candidates] & (candidates != i)]
        if candidates.size == 0:
            continue
        inside = haversine_km(lat[i], lon[i], lat[candidates], lon[candidates]) <= d_window[i]
        dependents = candidates[inside]
        mainshock[dependents] = i
        assigned[dependents] = True

    return DeclusterResult(mainshock_index=mainshock, is_mainshock=~assigned)


def run(conn: psycopg.Connection, run: Run) -> dict:
    """Recalcula o declustering do catálogo inteiro e grava só o que mudou."""
    rows = conn.execute(
        """
        SELECT event_id, extract(epoch FROM event_time) / 86400, latitude, longitude, magnitude
        FROM core.earthquake
        """
    ).fetchall()
    if not rows:
        raise RuntimeError("Catálogo vazio; nada para agrupar.")

    ids = np.array([r[0] for r in rows], dtype=object)
    data = np.array([r[1:] for r in rows], dtype=float)
    started = time.perf_counter()
    result = gardner_knopoff(data[:, 0], data[:, 1], data[:, 2], data[:, 3])
    elapsed = time.perf_counter() - started

    mainshock_ids = ids[result.mainshock_index]
    conn.execute(
        """
        CREATE TEMP TABLE decluster_result (
            event_id text PRIMARY KEY, mainshock_id text, is_mainshock boolean, batch integer
        )
        """
    )
    with conn.cursor().copy("COPY decluster_result FROM STDIN") as copy:
        for n, (event_id, main_id, is_main) in enumerate(
            zip(ids, mainshock_ids, result.is_mainshock, strict=True)
        ):
            copy.write_row((event_id, main_id, bool(is_main), n // UPDATE_BATCH_ROWS))
    conn.execute("CREATE INDEX ON decluster_result (batch)")
    conn.execute("ANALYZE decluster_result")

    # Tudo na mesma transação: ou o catálogo inteiro muda, ou nada muda.
    changed = 0
    for batch in range(-(-len(ids) // UPDATE_BATCH_ROWS)):
        changed += conn.execute(
            """
            UPDATE core.earthquake e
            SET mainshock_id = d.mainshock_id,
                is_mainshock = d.is_mainshock
            FROM decluster_result d
            WHERE d.batch = %s
              AND e.event_id = d.event_id
              AND (e.mainshock_id IS DISTINCT FROM d.mainshock_id
                   OR e.is_mainshock IS DISTINCT FROM d.is_mainshock)
            """,
            (batch,),
        ).rowcount
    conn.execute("DROP TABLE decluster_result")
    conn.commit()

    stats = {
        "events": len(ids),
        "mainshocks": result.n_mainshocks,
        "dependents": len(ids) - result.n_mainshocks,
        "rows_changed": changed,
        "seconds": round(elapsed, 1),
    }
    run.stats.update(stats)
    log.info(
        "Declustering: %d eventos, %d choques principais (%.1f%%), %d linhas alteradas em %.1fs",
        stats["events"], stats["mainshocks"], 100 * stats["mainshocks"] / stats["events"],
        changed, elapsed,
    )
    return stats
