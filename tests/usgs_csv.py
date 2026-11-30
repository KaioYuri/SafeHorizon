"""Gera CSVs no formato exato da API FDSN da USGS para os testes."""

from __future__ import annotations

import csv
import io

from safehorizon.usgs import CSV_COLUMNS

DEFAULTS = {
    "magType": "mb", "nst": "50", "gap": "40", "dmin": "1.2", "rms": "0.9", "net": "us",
    "type": "earthquake", "horizontalError": "7.1", "depthError": "1.9", "magError": "0.05",
    "magNst": "40", "status": "reviewed", "locationSource": "us", "magSource": "us",
}


def event(event_id: str, time: str, mag: float, lat: float = 0.0, lon: float = 0.0,
          depth: float = 10.0, place: str = "100 km N of Somewhere, Chile",
          updated: str = "2024-06-01T00:00:00.000Z", **overrides) -> dict:
    row = {**DEFAULTS, "id": event_id, "time": time, "updated": updated, "latitude": lat,
           "longitude": lon, "depth": depth, "mag": mag, "place": place}
    row.update(overrides)
    return row


def build_csv(rows: list[dict]) -> str:
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=list(CSV_COLUMNS), lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    return buffer.getvalue()
