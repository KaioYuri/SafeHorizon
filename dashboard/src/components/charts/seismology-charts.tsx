"use client";

import { useMemo } from "react";

import { DEPTH_SHORT, formatDecimal, formatInt } from "@/lib/format";
import type { BValueYear, DepthBin, GutenbergRichterFit, MagnitudeBin } from "@/lib/types";

import { EChart } from "./echart";
import { DEPTH_SLOT, baseOption, categoryAxis, tooltipRow, useChartColors, valueAxis } from "./theme";

/** Curva de Gutenberg–Richter: N(>=M) observado, frequência por bin e reta ajustada, em escala log. */
export function GutenbergRichterChart({ bins, fit }: { bins: MagnitudeBin[]; fit: GutenbergRichterFit }) {
  const c = useChartColors();

  const option = useMemo(() => {
    const data = bins.filter((b) => b.events > 0);
    const fitLine =
      fit.bValue !== null && fit.aValue !== null && fit.mc !== null
        ? data
            .filter((b) => b.magnitude >= fit.mc!)
            .map((b) => [b.magnitude, 10 ** (fit.aValue! - fit.bValue! * b.magnitude)])
        : [];

    return {
      ...baseOption(c),
      grid: { left: 8, right: 16, top: 34, bottom: 8, containLabel: true },
      legend: { ...baseOption(c).legend, data: ["N(≥M) observado", "Eventos no bin", "Ajuste G–R"] },
      tooltip: {
        ...baseOption(c).tooltip,
        trigger: "axis",
        axisPointer: { type: "line", lineStyle: { color: c.axis } },
        formatter: (params: { seriesName: string; value: [number, number]; color: string }[]) => {
          const m = params[0]?.value[0];
          return [
            `<div style="font-weight:600;margin-bottom:6px">M ${formatDecimal(m)}</div>`,
            ...params.map((p) => tooltipRow(p.color, p.seriesName, formatInt(Math.round(p.value[1])))),
          ].join("");
        },
      },
      xAxis: valueAxis(c, {
        name: "magnitude",
        nameLocation: "middle",
        nameGap: 26,
        min: (v: { min: number }) => Math.floor(v.min * 2) / 2,
        max: (v: { max: number }) => Math.ceil(v.max * 2) / 2,
        splitLine: { show: false },
        axisLine: { show: true, lineStyle: { color: c.axis } },
      }),
      yAxis: valueAxis(c, { type: "log", logBase: 10, name: "eventos (log)", nameGap: 8, min: 1 }),
      series: [
        {
          name: "Eventos no bin",
          type: "bar",
          data: data.map((b) => [b.magnitude, b.events]),
          barWidth: "60%",
          itemStyle: { color: c.axis, borderRadius: [2, 2, 0, 0] },
        },
        {
          name: "N(≥M) observado",
          type: "scatter",
          data: data.map((b) => [b.magnitude, b.cumulative]),
          symbolSize: 8,
          itemStyle: { color: c.series[0], borderColor: c.surface, borderWidth: 2 },
          z: 4,
        },
        {
          name: "Ajuste G–R",
          type: "line",
          data: fitLine,
          showSymbol: false,
          lineStyle: { color: c.series[1], width: 2 },
          itemStyle: { color: c.series[1] },
          z: 5,
          markLine:
            fit.mc !== null
              ? {
                  silent: true,
                  symbol: "none",
                  lineStyle: { color: c.text2, type: "dashed", width: 1 },
                  label: { formatter: `Mc ${formatDecimal(fit.mc)}`, color: c.text2, fontSize: 11 },
                  data: [{ xAxis: fit.mc }],
                }
              : undefined,
        },
      ],
    };
  }, [bins, fit, c]);

  return <EChart option={option} height={340} ariaLabel="Distribuição de Gutenberg–Richter em escala logarítmica" />;
}

/** Valor b por ano com faixa de ±1σ. */
export function BValueChart({ rows }: { rows: BValueYear[] }) {
  const c = useChartColors();

  const option = useMemo(() => {
    const years = rows.map((r) => String(r.year));
    const lower = rows.map((r) => r.bValue - r.bStd);
    const band = rows.map((r) => 2 * r.bStd);
    return {
      ...baseOption(c),
      grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
      tooltip: {
        ...baseOption(c).tooltip,
        trigger: "axis",
        formatter: (params: { dataIndex: number }[]) => {
          const r = rows[params[0]?.dataIndex ?? 0];
          if (!r) return "";
          return [
            `<div style="font-weight:600;margin-bottom:6px">${r.year}</div>`,
            tooltipRow(c.series[0], "Valor b", `${formatDecimal(r.bValue, 2)} ± ${formatDecimal(r.bStd, 2)}`),
            tooltipRow("transparent", "Eventos ≥ Mc", formatInt(r.nEvents)),
          ].join("");
        },
      },
      xAxis: categoryAxis(c, { data: years, boundaryGap: false, axisLabel: { color: c.muted, fontSize: 11, hideOverlap: true } }),
      yAxis: valueAxis(c, { scale: true, splitNumber: 4 }),
      series: [
        { type: "line", data: lower, stack: "sigma", lineStyle: { opacity: 0 }, showSymbol: false, silent: true },
        {
          type: "line",
          data: band,
          stack: "sigma",
          lineStyle: { opacity: 0 },
          showSymbol: false,
          silent: true,
          areaStyle: { color: c.series[0], opacity: 0.15 },
        },
        {
          name: "Valor b",
          type: "line",
          data: rows.map((r) => r.bValue),
          showSymbol: rows.length < 40,
          symbolSize: 6,
          lineStyle: { color: c.series[0], width: 2 },
          itemStyle: { color: c.series[0] },
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { color: c.text2, type: "dashed", width: 1 },
            label: { formatter: "b = 1", color: c.text2, fontSize: 11, position: "insideEndTop" },
            data: [{ yAxis: 1 }],
          },
        },
      ],
    };
  }, [rows, c]);

  return <EChart option={option} height={260} ariaLabel="Valor b de Gutenberg–Richter por ano, com faixa de um desvio padrão" />;
}

/** Perfil de profundidade: o eixo vertical desce como um corte na crosta. */
export function DepthProfileChart({ rows }: { rows: DepthBin[] }) {
  const c = useChartColors();

  const option = useMemo(
    () => ({
      ...baseOption(c),
      grid: { left: 8, right: 16, top: 30, bottom: 28, containLabel: true },
      legend: { ...baseOption(c).legend, data: ["Rasa", "Intermediária", "Profunda"] },
      tooltip: {
        ...baseOption(c).tooltip,
        trigger: "item",
        formatter: (p: { dataIndex: number; seriesName: string; color: string }) => {
          const r = rows[p.dataIndex];
          if (!r) return "";
          return [
            `<div style="font-weight:600;margin-bottom:6px">${r.depthFrom}–${r.depthTo} km</div>`,
            tooltipRow(p.color, "Eventos", formatInt(r.events)),
            tooltipRow("transparent", "Magnitude média", formatDecimal(r.avgMagnitude, 2)),
          ].join("");
        },
      },
      xAxis: valueAxis(c, { type: "log", logBase: 10, min: 1, name: "eventos (log)", nameLocation: "middle", nameGap: 24 }),
      yAxis: categoryAxis(c, {
        data: rows.map((r) => `${r.depthFrom}`),
        inverse: true,
        name: "km",
        nameLocation: "start",
        axisLabel: { color: c.muted, fontSize: 10, interval: 2 },
      }),
      // Uma série por classe mantém a legenda e a cor fixa de cada classe. Cada
      // faixa só tem valor em uma delas, então as barras se sobrepõem no mesmo
      // lugar (barGap -100%) em vez de empilhar, o que não funciona em eixo log.
      series: (["shallow", "intermediate", "deep"] as const).map((cls) => ({
        name: DEPTH_SHORT[cls],
        type: "bar",
        barGap: "-100%",
        barCategoryGap: "15%",
        itemStyle: { color: c.series[DEPTH_SLOT[cls]!], borderRadius: [0, 3, 3, 0] },
        data: rows.map((r) => (r.depthClass === cls ? r.events : null)),
      })),
    }),
    [rows, c],
  );

  return <EChart option={option} height={420} ariaLabel="Número de eventos por faixa de profundidade de 20 km" />;
}
