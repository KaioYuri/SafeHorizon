"use client";

import { useMemo } from "react";

import { MODEL_LABELS, formatDecimal, formatInt, formatMonth } from "@/lib/format";
import type { PredictionPoint, SeriesPoint } from "@/lib/types";

import { EChart } from "./echart";
import { MODEL_SLOT, baseOption, tooltipRow, useChartColors, valueAxis } from "./theme";

/** Início do zoom (0–100) para abrir mostrando os últimos `years` anos + a previsão. */
function initialZoom(series: SeriesPoint[], future: PredictionPoint[], years: number): number {
  const first = series[0]?.month;
  const last = future[future.length - 1]?.month ?? series[series.length - 1]?.month;
  if (!first || !last) return 0;
  const t0 = Date.parse(first);
  const span = Date.parse(last) - t0;
  const cutoff = Date.parse(series[series.length - 1]!.month) - years * 365.25 * 86_400_000;
  return span > 0 ? Math.min(100, Math.max(0, (100 * (cutoff - t0)) / span)) : 0;
}

interface Props {
  series: SeriesPoint[];
  backtest: PredictionPoint[];
  forecast: PredictionPoint[];
  model: string;
  level: number;
}

export function ForecastChart({ series, backtest, forecast, model, level }: Props) {
  const c = useChartColors();

  const option = useMemo(() => {
    const color = c.series[MODEL_SLOT[model] ?? 0];
    const name = MODEL_LABELS[model] ?? model;
    const fut = forecast.filter((p) => p.model === model);
    const back = backtest.filter((p) => p.model === model);
    const pct = Math.round(level * 100);

    // Liga a última observação ao primeiro mês previsto para a linha não ter buraco.
    const last = series[series.length - 1];
    const futLine = [...(last ? [[last.month, last.actual]] : []), ...fut.map((p) => [p.month, p.predicted])];

    const folds = [...new Set(back.map((p) => p.fold))];
    const start = initialZoom(series, fut, 12);

    return {
      ...baseOption(c),
      grid: { left: 8, right: 16, top: 34, bottom: 56, containLabel: true },
      legend: {
        ...baseOption(c).legend,
        data: ["Observado", `Backtest (${name})`, `Previsão (${name})`, `Intervalo de ${pct}%`],
      },
      tooltip: {
        ...baseOption(c).tooltip,
        trigger: "axis",
        formatter: (params: { seriesName: string; value: [string, number | null]; color: string }[]) => {
          const visible = params.filter((p) => p.value[1] !== null && !p.seriesName.startsWith("_"));
          if (!visible.length) return "";
          const month = formatMonth(`${visible[0]!.value[0]}T00:00:00Z`);
          const f = fut.find((p) => p.month === visible[0]!.value[0]);
          return [
            `<div style="font-weight:600;margin-bottom:6px">${month}</div>`,
            ...visible
              .filter((p) => !p.seriesName.startsWith("Intervalo"))
              .map((p) => tooltipRow(p.color, p.seriesName, formatDecimal(p.value[1] as number, 0))),
            f && f.lower !== null && f.upper !== null
              ? tooltipRow("transparent", `Intervalo ${pct}%`, `${formatInt(f.lower)} – ${formatInt(f.upper)}`)
              : "",
          ].join("");
        },
      },
      xAxis: {
        type: "time",
        axisLine: { lineStyle: { color: c.axis } },
        axisTick: { show: false },
        axisLabel: { color: c.muted, fontSize: 11, hideOverlap: true },
        splitLine: { show: false },
      },
      yAxis: valueAxis(c, { name: "por mês", nameGap: 8, min: 0 }),
      dataZoom: [
        { type: "inside", start, end: 100 },
        {
          type: "slider",
          start,
          end: 100,
          height: 22,
          bottom: 8,
          borderColor: c.grid,
          fillerColor: "rgba(127,127,127,.12)",
          handleStyle: { color: c.surface, borderColor: c.axis },
          textStyle: { color: c.muted },
          dataBackground: { lineStyle: { color: c.axis }, areaStyle: { color: c.surface2 } },
        },
      ],
      series: [
        {
          name: "_lower",
          type: "line",
          stack: "band",
          data: fut.map((p) => [p.month, p.lower]),
          lineStyle: { opacity: 0 },
          showSymbol: false,
          silent: true,
        },
        {
          name: `Intervalo de ${pct}%`,
          type: "line",
          stack: "band",
          data: fut.map((p) => [p.month, p.upper !== null && p.lower !== null ? p.upper - p.lower : null]),
          lineStyle: { opacity: 0 },
          showSymbol: false,
          areaStyle: { color, opacity: 0.18 },
          itemStyle: { color, opacity: 0.4 },
          silent: true,
        },
        {
          name: "Observado",
          type: "line",
          data: series.map((p) => [p.month, p.actual]),
          showSymbol: false,
          lineStyle: { color: c.text2, width: 1.5 },
          itemStyle: { color: c.text2 },
        },
        // Uma linha por dobra: são previsões feitas em origens diferentes.
        ...folds.map((fold, i) => ({
          name: `Backtest (${name})`,
          type: "line",
          data: back.filter((p) => p.fold === fold).map((p) => [p.month, p.predicted]),
          showSymbol: false,
          lineStyle: { color, width: 2, type: "dashed" },
          itemStyle: { color },
          z: 4,
          legendHoverLink: i === 0,
        })),
        {
          name: `Previsão (${name})`,
          type: "line",
          data: futLine,
          showSymbol: false,
          lineStyle: { color, width: 2.5 },
          itemStyle: { color },
          z: 5,
        },
      ],
    };
  }, [series, backtest, forecast, model, level, c]);

  return <EChart option={option} height={380} ariaLabel="Série mensal observada, backtest e previsão com intervalo" />;
}
