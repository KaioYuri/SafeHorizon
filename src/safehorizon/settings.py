"""Configuração lida do ambiente, com padrões pensados para o catálogo global."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

# A rede global da USGS só é razoavelmente completa a partir de ~M4.5;
# abaixo disso o catálogo reflete mais a densidade de estações do que a sismicidade.
DEFAULT_MIN_MAGNITUDE = 4.5
DEFAULT_CATALOG_START = date(1974, 1, 1)


def _default_migrations_dir() -> Path:
    env = os.getenv("SAFEHORIZON_MIGRATIONS_DIR")
    if env:
        return Path(env)
    return Path(__file__).resolve().parents[2] / "warehouse" / "migrations"


@dataclass(frozen=True)
class Settings:
    database_url: str
    min_magnitude: float = DEFAULT_MIN_MAGNITUDE
    catalog_start: date = DEFAULT_CATALOG_START
    migrations_dir: Path = field(default_factory=_default_migrations_dir)

    @classmethod
    def from_env(cls, database_url: str | None = None) -> Settings:
        url = database_url or os.getenv("SAFEHORIZON_DATABASE_URL") or os.getenv("DATABASE_URL")
        if not url:
            raise RuntimeError(
                "Defina SAFEHORIZON_DATABASE_URL (ex.: postgresql://user:senha@localhost:5432/safehorizon)."
            )
        kwargs: dict = {"database_url": url}
        if value := os.getenv("SAFEHORIZON_MIN_MAGNITUDE"):
            kwargs["min_magnitude"] = float(value)
        if value := os.getenv("SAFEHORIZON_CATALOG_START"):
            kwargs["catalog_start"] = date.fromisoformat(value)
        return cls(**kwargs)
