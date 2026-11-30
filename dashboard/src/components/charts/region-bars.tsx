"use client";

import { useMemo } from "react";

import { formatDecimal, formatInt, formatPercent } from "@/lib/format";
import type { TopRegion } from "@/lib/types";

import { EChart } from "./echart";
import { baseOption, categoryAxis, tooltipRow, useChartColors, valueAxis } from "./theme";

interface Props {
  rows: TopRegion[];
  selected: number[];
  onToggle: (regionId: number) => void;
}

export function RegionBars({ rows, selected, onToggle }: Props) {
  const c = useChartColors();

  const option = useMemo(() => {
    const ordered = [...rows].reverse(); // maior no topo
    const anySelected = selected.length > 0;
    return {
      ...baseOption(c),
      grid: { left: 4, right: 16, top: 4, bottom: 4, containLabel: true },
      tooltip: {
        ...baseOption(c).tooltip,
        trigger: "item",
        formatter: (p: { dataIndex: number }) => {
          const r = ordered[p.dataIndex];
          if (!r) return "";
          return [
            `<div style="font-weight:600;margin-bottom:6px">${r.rank}º · ${r.name}</div>`,
            tooltipRow(c.series[0], "Eventos", formatInt(r.events)),
            tooltipRow("transparent", "M6+", formatInt(r.m6Plus)),
            tooltipRow("transparent", "Maior magnitude", `M${formatDecimal(r.maxMagnitude)}`),
            tooltipRow("transparent", "Energia liberada", formatPercent(r.energyPct)),
            `<div style="color:${c.muted};margin-top:6px;font-size:11px">Clique para ${selected.includes(r.regionId) ? "remover do" : "aplicar como"} filtro</div>`,
          ].join("");
        },
      },
      xAxis: valueAxis(c, { splitNumber: 3 }),
      yAxis: categoryAxis(c, {
        data: ordered.map((r) => r.name),
        axisLine: { show: false },
        axisLabel: { color: c.text2, fontSize: 11, width: 130, overflow: "truncate" },
      }),
      series: [
        {
          type: "bar",
          barMaxWidth: 16,
          barCategoryGap: "28%",
          data: ordered.map((r) => ({
            value: r.events,
            itemStyle: {
              color: c.series[0],
              borderRadius: [0, 4, 4, 0],
              opacity: anySelected && !selected.includes(r.regionId) ? 0.35 : 1,
            },
          })),
        },
      ],
    };
  }, [rows, selected, c]);

  const height = Math.max(220, rows.length * 26 + 16);
  return (
    <EChart
      option={option}
      height={height}
      ariaLabel="Regiões com mais eventos"
      onClick={(e) => {
        const ordered = [...rows].reverse();
        const r = ordered[e.dataIndex];
        if (r) onToggle(r.regionId);
      }}
    />
  );
}

export function RegionTable({ rows }: { rows: TopRegion[] }) {
  return (
    <table className="tnum w-full text-xs">
      <thead className="sticky top-0 bg-surface text-left text-muted">
        <tr>
          <th className="py-1.5 font-medium">#</th>
          <th className="py-1.5 font-medium">Região</th>
          <th className="py-1.5 text-right font-medium">Eventos</th>
          <th className="py-1.5 text-right font-medium">M6+</th>
          <th className="py-1.5 text-right font-medium">Maior</th>
          <th className="py-1.5 text-right font-medium">Energia</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.regionId} className="border-t border-line">
            <td className="py-1.5 text-muted">{r.rank}</td>
            <td className="py-1.5">{r.name}</td>
            <td className="py-1.5 text-right">{formatInt(r.events)}</td>
            <td className="py-1.5 text-right">{formatInt(r.m6Plus)}</td>
            <td className="py-1.5 text-right">{formatDecimal(r.maxMagnitude)}</td>
            <td className="py-1.5 text-right">{formatPercent(r.energyPct)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
