"use client";

import { useMemo } from "react";

import { formatDecimal, formatInt, formatPercent } from "@/lib/format";
import { GRAIN_NOUN, periodLabel } from "@/lib/grain";
import type { ActivityRow, Grain } from "@/lib/types";

import { EChart } from "./echart";
import { baseOption, categoryAxis, tooltipRow, useChartColors, valueAxis } from "./theme";

const BANDS = ["< M5", "M5–5,9", "M6–6,9", "M7+"] as const;

function bands(r: ActivityRow): [number, number, number, number] {
  return [r.events - r.m5Plus, r.m5Plus - r.m6Plus, r.m6Plus - r.m7Plus, r.m7Plus];
}

interface Props {
  rows: ActivityRow[];
  grain: Grain;
  onSelectPeriod?: (period: string) => void;
  height?: number;
}

export function ActivityChart({ rows, grain, onSelectPeriod, height = 320 }: Props) {
  const c = useChartColors();

  const option = useMemo(() => {
    const labels = rows.map((r) => periodLabel(r.period, grain));
    const stacked = rows.map(bands);
    const zoom = rows.length > 80;
    return {
      ...baseOption(c),
      grid: { left: 8, right: 12, top: 34, bottom: zoom ? 56 : 8, containLabel: true },
      legend: { ...baseOption(c).legend, data: [...BANDS, "Média móvel (12)"] },
      tooltip: {
        ...baseOption(c).tooltip,
        trigger: "axis",
        axisPointer: { type: "shadow", shadowStyle: { color: c.surface2, opacity: 0.6 } },
        formatter: (params: { dataIndex: number }[]) => {
          const i = params[0]?.dataIndex ?? 0;
          const r = rows[i];
          if (!r) return "";
          const b = stacked[i]!;
          const lines = [
            `<div style="font-weight:600;margin-bottom:6px">${labels[i]}</div>`,
            ...[3, 2, 1, 0].map((k) => tooltipRow(c.mag[k]!, BANDS[k]!, formatInt(b[k]!))),
            `<div style="border-top:1px solid ${c.grid};margin:6px 0"></div>`,
            tooltipRow("transparent", "Total", formatInt(r.events)),
            tooltipRow("transparent", "Maior magnitude", r.maxMagnitude ? `M${formatDecimal(r.maxMagnitude)}` : "–"),
          ];
          if (r.changePct !== null) {
            lines.push(tooltipRow("transparent", `vs. ${GRAIN_NOUN[grain]} anterior`, `${r.changePct > 0 ? "+" : ""}${formatPercent(r.changePct, 0)}`));
          }
          if (onSelectPeriod) lines.push(`<div style="color:${c.muted};margin-top:6px;font-size:11px">Clique para detalhar este período</div>`);
          return lines.join("");
        },
      },
      xAxis: categoryAxis(c, { data: labels, axisLabel: { color: c.muted, fontSize: 11, hideOverlap: true } }),
      yAxis: valueAxis(c, { name: "eventos", nameLocation: "end", nameGap: 8 }),
      dataZoom: zoom
        ? [
            { type: "inside", start: 70, end: 100 },
            {
              type: "slider",
              start: 70,
              end: 100,
              height: 22,
              bottom: 8,
              borderColor: c.grid,
              fillerColor: "rgba(127,127,127,.12)",
              handleStyle: { color: c.surface, borderColor: c.axis },
              textStyle: { color: c.muted },
              dataBackground: { lineStyle: { color: c.axis }, areaStyle: { color: c.surface2 } },
            },
          ]
        : [],
      series: [
        ...BANDS.map((name, k) => ({
          name,
          type: "bar",
          stack: "events",
          barMaxWidth: 28,
          barCategoryGap: "20%",
          // 1 px de cada lado = 2 px de separação entre segmentos empilhados
          itemStyle: { color: c.mag[k], borderColor: c.surface, borderWidth: rows.length > 150 ? 0 : 1 },
          emphasis: { focus: "series" },
          data: stacked.map((b) => b[k]),
        })),
        {
          name: "Média móvel (12)",
          type: "line",
          data: rows.map((r) => (r.rollingAvg === null ? null : Number(r.rollingAvg.toFixed(1)))),
          showSymbol: false,
          smooth: false,
          lineStyle: { color: c.text2, width: 2 },
          itemStyle: { color: c.text2 },
          z: 5,
        },
      ],
    };
  }, [rows, grain, c, onSelectPeriod]);

  return (
    <EChart
      option={option}
      height={height}
      ariaLabel={`Eventos por ${GRAIN_NOUN[grain]}, empilhados por faixa de magnitude`}
      onClick={
        onSelectPeriod
          ? (e) => {
              const row = rows[e.dataIndex];
              if (row && e.componentType === "series") onSelectPeriod(row.period);
            }
          : undefined
      }
    />
  );
}

export function ActivityTable({ rows, grain }: { rows: ActivityRow[]; grain: Grain }) {
  return (
    <table className="tnum w-full text-xs">
      <thead className="sticky top-0 bg-surface text-left text-muted">
        <tr>
          <th className="py-1.5 font-medium">Período</th>
          <th className="py-1.5 text-right font-medium">Eventos</th>
          {BANDS.slice(1).map((b) => (
            <th key={b} className="py-1.5 text-right font-medium">{b.replace("–5,9", "+").replace("–6,9", "+")}</th>
          ))}
          <th className="py-1.5 text-right font-medium">Maior</th>
        </tr>
      </thead>
      <tbody>
        {[...rows].reverse().map((r) => (
          <tr key={r.period} className="border-t border-line">
            <td className="py-1.5">{periodLabel(r.period, grain)}</td>
            <td className="py-1.5 text-right">{formatInt(r.events)}</td>
            <td className="py-1.5 text-right">{formatInt(r.m5Plus)}</td>
            <td className="py-1.5 text-right">{formatInt(r.m6Plus)}</td>
            <td className="py-1.5 text-right">{formatInt(r.m7Plus)}</td>
            <td className="py-1.5 text-right">{r.maxMagnitude ? formatDecimal(r.maxMagnitude) : "–"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
