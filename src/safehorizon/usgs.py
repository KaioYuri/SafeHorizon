"""Cliente da API FDSN de eventos da USGS.

A API devolve no máximo 20.000 eventos por consulta. Antes de baixar, cada
janela é contada e, se passar do limite, dividida ao meio até caber.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import date, datetime, time, timedelta, timezone

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

log = logging.getLogger(__name__)

BASE_URL = "https://earthquake.usgs.gov/fdsnws/event/1"
MAX_EVENTS_PER_QUERY = 20_000

# Contrato com o CSV da API: nome da coluna na USGS -> coluna em raw.usgs_event.
# A carga usa COPY posicional, então qualquer mudança aqui precisa quebrar alto.
CSV_COLUMNS: dict[str, str] = {
    "time": "time",
    "latitude": "latitude",
    "longitude": "longitude",
    "depth": "depth",
    "mag": "mag",
    "magType": "mag_type",
    "nst": "nst",
    "gap": "gap",
    "dmin": "dmin",
    "rms": "rms",
    "net": "net",
    "id": "id",
    "updated": "updated",
    "place": "place",
    "type": "type",
    "horizontalError": "horizontal_error",
    "depthError": "depth_error",
    "magError": "mag_error",
    "magNst": "mag_nst",
    "status": "status",
    "locationSource": "location_source",
    "magSource": "mag_source",
}

Window = tuple[datetime, datetime]


class SchemaDriftError(RuntimeError):
    """O CSV da USGS não tem mais as colunas esperadas."""


def validate_header(csv_text: str) -> None:
    header = csv_text.split("\n", 1)[0].strip().lstrip("﻿")
    received = header.split(",")
    expected = list(CSV_COLUMNS)
    if received == expected:
        return
    missing = sorted(set(expected) - set(received))
    extra = sorted(set(received) - set(expected))
    if not missing and not extra:
        raise SchemaDriftError("As colunas do CSV da USGS mudaram de ordem.")
    raise SchemaDriftError(
        f"O CSV da USGS mudou. Faltando: {', '.join(missing) or '-'}; novas: {', '.join(extra) or '-'}."
    )


def _utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def _fmt(dt: datetime) -> str:
    return _utc(dt).strftime("%Y-%m-%dT%H:%M:%S")


def yearly_slices(start: date, end: date) -> list[Window]:
    """Divide [start, end] (fim inclusivo) em janelas UTC alinhadas ao ano civil."""
    cur = datetime.combine(start, time.min, tzinfo=timezone.utc)
    final = datetime.combine(end, time.min, tzinfo=timezone.utc) + timedelta(days=1)
    slices: list[Window] = []
    while cur < final:
        nxt = min(datetime(cur.year + 1, 1, 1, tzinfo=timezone.utc), final)
        slices.append((cur, nxt))
        cur = nxt
    return slices


def plan_windows(
    start: datetime,
    end: datetime,
    count_fn: Callable[[datetime, datetime], int],
    max_events: int = MAX_EVENTS_PER_QUERY,
    min_span: timedelta = timedelta(hours=1),
) -> list[Window]:
    """Divide [start, end) ao meio até cada janela ter no máximo `max_events` eventos.

    Janelas vazias são descartadas.
    """
    windows: list[Window] = []
    stack: list[Window] = [(start, end)]
    while stack:
        s, e = stack.pop()
        n = count_fn(s, e)
        if n <= max_events or e - s <= min_span:
            if n > max_events:
                log.warning("Janela %s–%s ainda tem %d eventos; o resultado virá truncado", s, e, n)
            if n:
                windows.append((s, e))
            continue
        mid = s + (e - s) / 2
        stack.extend([(mid, e), (s, mid)])
    return sorted(windows)


def build_session(retries: int = 5, backoff: float = 1.0) -> requests.Session:
    retry = Retry(
        total=retries,
        backoff_factor=backoff,
        status_forcelist=(429, 500, 502, 503, 504),
        allowed_methods=frozenset({"GET"}),
        respect_retry_after_header=True,
    )
    session = requests.Session()
    session.mount("https://", HTTPAdapter(max_retries=retry))
    session.headers["User-Agent"] = "safehorizon-pipeline"
    return session


class UsgsClient:
    def __init__(
        self,
        session: requests.Session | None = None,
        base_url: str = BASE_URL,
        timeout: float = 180,
    ) -> None:
        self.session = session or build_session()
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout

    def _params(
        self, start: datetime, end: datetime, min_magnitude: float, updated_after: datetime | None
    ) -> dict:
        params = {"starttime": _fmt(start), "endtime": _fmt(end), "minmagnitude": min_magnitude}
        if updated_after is not None:
            params["updatedafter"] = _fmt(updated_after)
        return params

    def count(
        self,
        start: datetime,
        end: datetime,
        min_magnitude: float,
        updated_after: datetime | None = None,
    ) -> int:
        resp = self.session.get(
            f"{self.base_url}/count",
            params={"format": "geojson", **self._params(start, end, min_magnitude, updated_after)},
            timeout=60,
        )
        resp.raise_for_status()
        return int(resp.json()["count"])

    def fetch_csv(
        self,
        start: datetime,
        end: datetime,
        min_magnitude: float,
        updated_after: datetime | None = None,
    ) -> str:
        """CSV bruto da janela, com cabeçalho. String vazia quando não há eventos."""
        resp = self.session.get(
            f"{self.base_url}/query",
            params={
                "format": "csv",
                "orderby": "time-asc",
                **self._params(start, end, min_magnitude, updated_after),
            },
            timeout=self.timeout,
        )
        resp.raise_for_status()
        if resp.status_code == 204 or not resp.text.strip():
            return ""
        resp.encoding = "utf-8"
        return resp.text

    def plan(
        self,
        start: datetime,
        end: datetime,
        min_magnitude: float,
        updated_after: datetime | None = None,
    ) -> list[Window]:
        return plan_windows(
            start, end, lambda s, e: self.count(s, e, min_magnitude, updated_after)
        )
