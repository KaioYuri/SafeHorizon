"""Implementação de referência, em NumPy, da estatística servida pelo warehouse.

O dashboard calcula Gutenberg–Richter em SQL (mart.gutenberg_richter); os testes
de integração comparam aquele resultado com este, que é simples de auditar.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass

import numpy as np


def _as_array(mags: Iterable[float]) -> np.ndarray:
    m = np.asarray(list(mags) if not hasattr(mags, "__array__") else mags, dtype=float)
    return m[~np.isnan(m)]


def magnitude_of_completeness(
    mags: Iterable[float], bin_width: float = 0.1, correction: float = 0.2
) -> float:
    """Magnitude de completude (Mc) pelo método da curvatura máxima (MAXC).

    Mc é o bin com mais eventos mais uma correção empírica; +0,2 é o padrão da
    literatura, porque o MAXC tende a subestimar Mc (Woessner & Wiemer, 2005).
    """
    m = _as_array(mags)
    if m.size == 0:
        raise ValueError("Sem magnitudes para estimar Mc.")
    binned = np.round(np.round(m / bin_width) * bin_width, 2)
    values, counts = np.unique(binned, return_counts=True)
    return float(round(values[np.argmax(counts)] + correction, 2))


@dataclass(frozen=True)
class GutenbergRichter:
    """Ajuste de log10 N(>=M) = a − b·M."""

    a: float
    b: float
    b_std: float
    mc: float
    n: int

    def expected_count(self, magnitude: float) -> float:
        """Número esperado de eventos >= magnitude no período do catálogo."""
        return float(10 ** (self.a - self.b * magnitude))


def gutenberg_richter(
    mags: Iterable[float], mc: float | None = None, bin_width: float = 0.1
) -> GutenbergRichter:
    """Valor b por máxima verossimilhança (Aki, 1965) com correção de bin de Utsu (1966).

    O desvio padrão segue Shi & Bolt (1982). Use `bin_width=0` para magnitudes contínuas.
    """
    m = _as_array(mags)
    if mc is None:
        mc = magnitude_of_completeness(m, bin_width=bin_width or 0.1)
    above = m[m >= mc - 1e-9]
    n = above.size
    if n < 2:
        raise ValueError(f"Eventos insuficientes acima de Mc={mc} ({n}).")
    mean = above.mean()
    b = np.log10(np.e) / (mean - (mc - bin_width / 2))
    b_std = 2.3 * b**2 * np.sqrt(np.sum((above - mean) ** 2) / (n * (n - 1)))
    a = np.log10(n) + b * mc
    return GutenbergRichter(a=float(a), b=float(b), b_std=float(b_std), mc=float(mc), n=int(n))


def poisson_probability(rate: float, years: float) -> float:
    """P(pelo menos um evento em `years` anos) num processo de Poisson de taxa anual `rate`."""
    return float(1 - np.exp(-rate * years))
