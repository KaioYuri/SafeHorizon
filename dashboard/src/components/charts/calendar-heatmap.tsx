"use client";

import { useMemo } from "react";

import { formatDecimal, formatInt } from "@/lib/format";
import type { CalendarCell } from "@/lib/types";

import { EChart } from "./echart";
import { baseOption, categoryAxis, useChartColors } from "./theme";

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

function quantile(values: number[], q: number) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}

interface Props {
  cells: CalendarCell[];
  onSelectMonth?: (year: number, month: number) => void;
}

/** Anos nas colunas e meses nas linhas: 50 anos cabem na largura sem rolagem. */
export function CalendarHeatmap({ cells, onSelectMonth }: Props) {
  const c = useChartColors();

  const option = useMemo(() => {
    const years = cells.length ? cells.map((x) => x.year) : [];
    const first = Math.min(...years);
    const last = Math.max(...years);
    const yearList = years.length ? Array.from({ length: last - first + 1 }, (_, i) => first + i) : [];
    const index = new Map(cells.map((x) => [`${x.year}-${x.month}`, x]));
    const data: [number, number, number][] = [];
    for (const [xi, year] of yearList.entries()) {
      for (let m = 1; m <= 12; m++) data.push([xi, m - 1, index.get(`${year}-${m}`)?.events ?? 0]);
    }
    // Teto no percentil 98: um mês de réplicas (Tōhoku, 2011) não apaga o resto da escala.
    const cap = Math.max(1, quantile(cells.map((x) => x.events), 0.98));

    return {
      ...baseOption(c),
      grid: { left: 4, right: 8, top: 4, bottom: 52, containLabel: true },
      tooltip: {
        ...baseOption(c).tooltip,
        formatter: (p: { value: [number, number, number] }) => {
          const [xi, mi, value] = p.value;
          const cell = index.get(`${yearList[xi]}-${mi + 1}`);
          return `<b>${MONTHS[mi]} ${yearList[xi]}</b><br/>${formatInt(value)} eventos${
            cell ? `<br/>maior: M${formatDecimal(cell.maxMagnitude)}` : ""
          }`;
        },
      },
      xAxis: categoryAxis(c, {
        data: yearList.map(String),
        splitArea: { show: false },
        axisLabel: { color: c.muted, fontSize: 10, hideOverlap: true },
      }),
      yAxis: categoryAxis(c, { data: MONTHS, inverse: true, axisLine: { show: false } }),
      visualMap: {
        min: 0,
        max: cap,
        calculable: false,
        orient: "horizontal",
        left: "center",
        bottom: 0,
        itemWidth: 10,
        itemHeight: 160,
        text: [`${formatInt(cap)}+`, "0"],
        textStyle: { color: c.muted, fontSize: 10 },
        inRange: { color: [c.seq[0], c.seq[1]] },
      },
      series: [
        {
          type: "heatmap",
          data,
          itemStyle: { borderColor: c.surface, borderWidth: 1, borderRadius: 2 },
          emphasis: { itemStyle: { borderColor: c.text, borderWidth: 1 } },
          progressive: 0,
        },
      ],
    };
  }, [cells, c]);

  return (
    <EChart
      option={option}
      height={300}
      ariaLabel="Mapa de calor de eventos por ano e mês"
      onClick={
        onSelectMonth
          ? (e) => {
              const [xi, mi] = e.value as [number, number, number];
              const years = cells.map((x) => x.year);
              onSelectMonth(Math.min(...years) + xi, mi + 1);
            }
          : undefined
      }
    />
  );
}
