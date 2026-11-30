"use client";

import { useMemo } from "react";

import { formatCompact } from "@/lib/format";

import { useTheme } from "@/components/providers";

export interface ChartColors {
  surface: string;
  surface2: string;
  text: string;
  text2: string;
  muted: string;
  grid: string;
  axis: string;
  ink: string;
  series: [string, string, string, string];
  mag: [string, string, string, string];
  seq: [string, string];
  good: string;
  warning: string;
  critical: string;
}

const FALLBACK: ChartColors = {
  surface: "#fcfcfb",
  surface2: "#f0efec",
  text: "#0b0b0b",
  text2: "#52514e",
  muted: "#898781",
  grid: "#e1e0d9",
  axis: "#c3c2b7",
  ink: "#0b0b0b",
  series: ["#2a78d6", "#eb6834", "#1baf7a", "#eda100"],
  mag: ["#86b6ef", "#3987e5", "#1c5cab", "#0d366b"],
  seq: ["#cde2fb", "#0d366b"],
  good: "#0ca30c",
  warning: "#fab219",
  critical: "#d03b3b",
};

function read(): ChartColors {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    surface: v("--surface"),
    surface2: v("--surface-2"),
    text: v("--text"),
    text2: v("--text-2"),
    muted: v("--muted"),
    grid: v("--grid"),
    axis: v("--axis"),
    ink: v("--ink"),
    series: [v("--series-1"), v("--series-2"), v("--series-3"), v("--series-4")],
    mag: [v("--mag-1"), v("--mag-2"), v("--mag-3"), v("--mag-4")],
    seq: [v("--seq-0"), v("--seq-1")],
    good: v("--good"),
    warning: v("--warning"),
    critical: v("--critical"),
  };
}

/** Cores do tema atual, lidas dos tokens CSS (canvas não enxerga variáveis CSS). */
export function useChartColors(): ChartColors {
  const { theme } = useTheme();
  // `theme` não é lido aqui, mas é ele que muda os tokens CSS lidos por read().
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (typeof document === "undefined" ? FALLBACK : read()), [theme]);
}

/** Cor fixa por entidade: o modelo mantém a cor mesmo que outro saia da lista. */
export const MODEL_SLOT: Record<string, number> = {
  climatology: 0,
  ets: 1,
  gradient_boosting: 2,
  prophet: 3,
};

export const DEPTH_SLOT: Record<string, number> = { shallow: 0, intermediate: 1, deep: 2 };

export function baseOption(c: ChartColors) {
  return {
    backgroundColor: "transparent",
    textStyle: { fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif", color: c.text2, fontSize: 11 },
    animationDuration: 300,
    aria: { enabled: true },
    tooltip: {
      backgroundColor: c.surface,
      borderColor: c.axis,
      borderWidth: 1,
      padding: [8, 10],
      textStyle: { color: c.text, fontSize: 12 },
      extraCssText: "border-radius:8px;box-shadow:0 6px 20px rgb(0 0 0 / .15);",
    },
    legend: {
      // Uma linha só; em telas estreitas vira rolagem em vez de invadir o gráfico.
      type: "scroll",
      top: 0,
      left: 0,
      right: 0,
      pageIconColor: c.text2,
      pageIconInactiveColor: c.axis,
      pageTextStyle: { color: c.muted },
      icon: "roundRect",
      itemWidth: 10,
      itemHeight: 10,
      itemGap: 14,
      textStyle: { color: c.text2, fontSize: 11 },
      inactiveColor: c.axis,
    },
  };
}

export function valueAxis(c: ChartColors, extra: Record<string, unknown> = {}) {
  return {
    type: "value",
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: { color: c.muted, fontSize: 11, formatter: (v: number) => formatCompact(v) },
    splitLine: { lineStyle: { color: c.grid, width: 1 } },
    nameTextStyle: { color: c.muted, fontSize: 11 },
    ...extra,
  };
}

export function categoryAxis(c: ChartColors, extra: Record<string, unknown> = {}) {
  return {
    type: "category",
    axisLine: { lineStyle: { color: c.axis } },
    axisTick: { show: false },
    axisLabel: { color: c.muted, fontSize: 11 },
    ...extra,
  };
}

/** Linha do tooltip: marcador da série + nome + valor em tinta de texto. */
export function tooltipRow(color: string, name: string, value: string) {
  return `<div style="display:flex;align-items:center;gap:8px;justify-content:space-between;min-width:170px">
    <span style="display:inline-flex;align-items:center;gap:6px"><span style="width:8px;height:8px;border-radius:2px;background:${color}"></span>${name}</span>
    <b style="font-variant-numeric:tabular-nums">${value}</b></div>`;
}
