"use client";

import clsx from "clsx";
import { AlertTriangle, CheckCircle2, Loader2, XCircle } from "lucide-react";
import { useMemo } from "react";

import { EChart } from "@/components/charts/echart";
import { baseOption, categoryAxis, tooltipRow, useChartColors, valueAxis } from "@/components/charts/theme";
import { KpiCard } from "@/components/ui/kpi-card";
import { Panel } from "@/components/ui/panel";
import { useApi } from "@/lib/api";
import {
  formatDate,
  formatDateTime,
  formatDecimal,
  formatDuration,
  formatInt,
  formatRelative,
  MODEL_LABELS,
} from "@/lib/format";
import type { LoadDay, PipelineData, PipelineRun, QualityCheck } from "@/lib/types";

const PIPELINE_LABELS: Record<string, string> = {
  usgs_sync: "Sync incremental",
  usgs_backfill: "Backfill histórico",
  quality: "Qualidade de dados",
  decluster: "Declustering",
  forecast: "Treino e previsão",
};

const CHECK_LABELS: Record<string, string> = {
  catalog_not_empty: "Catálogo não vazio",
  no_future_events: "Sem eventos no futuro",
  no_empty_months: "Sem meses vazios",
  freshness_hours: "Atualização (horas)",
  rejected_rows_pct_24h: "Linhas rejeitadas, 24 h (%)",
  unknown_region_pct: "Região desconhecida (%)",
  missing_depth_pct: "Sem profundidade (%)",
  stale_automatic_pct: "Sem revisão após 90 dias (%)",
  daily_volume_zscore: "Volume diário (z-score)",
};

export default function PipelinePage() {
  const q = useApi<PipelineData>("pipeline");
  const s = q.data?.summary;
  const failedChecks = q.data?.quality.filter((c) => !c.passed) ?? [];
  const lastSync = q.data?.runs.find((r) => r.pipeline === "usgs_sync");

  return (
    <div className="mx-auto max-w-[1600px] space-y-4">
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Estado do catálogo">
        <KpiCard label="Eventos no warehouse" value={formatInt(s?.events)} hint={s ? `${formatInt(s.regions)} regiões` : undefined} loading={q.isLoading} />
        <KpiCard label="Evento mais recente" value={s ? formatRelative(s.lastEvent) : "–"} hint={s ? formatDateTime(s.lastEvent) : undefined} loading={q.isLoading} />
        <KpiCard
          label="Último sync"
          value={lastSync ? formatRelative(lastSync.startedAt) : "–"}
          hint={lastSync ? `${lastSync.status === "success" ? "ok" : lastSync.status} · ${formatDuration(lastSync.durationSeconds)}` : "nenhum ainda"}
          loading={q.isLoading}
        />
        <KpiCard
          label="Verificações de qualidade"
          value={q.data ? `${q.data.quality.length - failedChecks.length}/${q.data.quality.length}` : "–"}
          hint={failedChecks.length ? `${failedChecks.length} com alerta` : "todas aprovadas"}
          loading={q.isLoading}
        />
      </section>

      <div className="grid gap-4 xl:grid-cols-5">
        <Panel className="xl:col-span-2" title="Qualidade de dados" subtitle="Última execução de cada verificação" loading={q.isLoading} error={q.error} expandable={false}>
          <ul className="divide-y divide-[var(--border)]">
            {q.data?.quality.map((c) => <CheckRow key={c.checkName} check={c} />)}
          </ul>
        </Panel>
        <Panel className="xl:col-span-3" title="Carga diária" subtitle="Eventos inseridos e revisados por dia, últimos 30 dias" loading={q.isLoading} error={q.error} empty={q.data?.loads.length === 0}>
          {q.data && <LoadChart rows={q.data.loads} />}
        </Panel>
      </div>

      <Panel title="Execuções recentes" subtitle="Airflow, GitHub Actions ou CLI: todas passam por ops.pipeline_run" loading={q.isLoading} error={q.error} expandable={false}>
        <div className="scroll-thin -mx-4 overflow-x-auto px-4">
          <table className="tnum w-full min-w-[760px] text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="pb-2 font-medium">Status</th>
                <th className="pb-2 font-medium">Pipeline</th>
                <th className="pb-2 font-medium">Início</th>
                <th className="pb-2 text-right font-medium">Duração</th>
                <th className="pb-2 pl-4 font-medium">Resultado</th>
                <th className="pb-2 font-medium">Origem</th>
              </tr>
            </thead>
            <tbody>
              {q.data?.runs.map((r) => (
                <tr key={r.runId} className="border-t border-line align-top">
                  <td className="py-2"><RunStatus status={r.status} /></td>
                  <td className="py-2">{PIPELINE_LABELS[r.pipeline] ?? r.pipeline}</td>
                  <td className="whitespace-nowrap py-2 text-fg-2">{formatDateTime(r.startedAt)}</td>
                  <td className="py-2 text-right">{formatDuration(r.durationSeconds)}</td>
                  <td className="max-w-[420px] py-2 pl-4 text-xs text-fg-2">
                    {r.error ? <span className="text-critical">{r.error}</span> : summarizeRun(r)}
                  </td>
                  <td className="max-w-[220px] truncate py-2 text-xs text-muted" title={r.orchestratorRunId ?? undefined}>
                    {origin(r.orchestratorRunId)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

function CheckRow({ check }: { check: QualityCheck }) {
  const Icon = check.passed ? CheckCircle2 : check.severity === "error" ? XCircle : AlertTriangle;
  const label = check.passed ? "ok" : check.severity === "error" ? "erro" : "alerta";
  const color = check.passed ? "var(--good)" : check.severity === "error" ? "var(--critical)" : "var(--warning)";
  return (
    <li className="flex items-start gap-3 py-2.5" title={check.details ?? undefined}>
      <Icon size={17} style={{ color }} className="mt-0.5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-fg">{CHECK_LABELS[check.checkName] ?? check.checkName}</span>
        <span className="block truncate text-xs text-muted">{check.details}</span>
      </span>
      <span className="text-right">
        <span className="tnum block text-sm font-semibold">{check.observed === null ? "–" : formatDecimal(check.observed, check.observed % 1 ? 2 : 0)}</span>
        <span className="block text-[11px] text-muted">
          {label} · limite {check.threshold === null ? "–" : formatDecimal(check.threshold, 0)}
        </span>
      </span>
    </li>
  );
}

function RunStatus({ status }: { status: PipelineRun["status"] }) {
  const map = {
    success: { Icon: CheckCircle2, color: "var(--good)", label: "sucesso" },
    failed: { Icon: XCircle, color: "var(--critical)", label: "falhou" },
    running: { Icon: Loader2, color: "var(--muted)", label: "rodando" },
  } as const;
  const { Icon, color, label } = map[status];
  return (
    <span className="inline-flex items-center gap-1.5 text-xs">
      <Icon size={14} style={{ color }} className={clsx(status === "running" && "animate-spin")} aria-hidden />
      {label}
    </span>
  );
}

function origin(label: string | null) {
  if (!label) return "CLI";
  if (label.startsWith("airflow:")) return `Airflow · ${label.split(":")[1]}`;
  if (label.startsWith("gha")) return "GitHub Actions";
  return label;
}

// O driver converte para camelCase também as chaves dentro do jsonb de stats.
function summarizeRun(r: PipelineRun): string {
  const st = r.stats as Record<string, number | string | null | undefined>;
  switch (r.pipeline) {
    case "usgs_sync":
    case "usgs_backfill":
      return `${formatInt(Number(st.received ?? 0))} recebidos · ${formatInt(Number(st.inserted ?? 0))} novos · ${formatInt(Number(st.updated ?? 0))} revisados · ${formatInt(Number(st.rejected ?? 0))} rejeitados`;
    case "decluster":
      return `${formatInt(Number(st.mainshocks ?? 0))} choques principais de ${formatInt(Number(st.events ?? 0))} · ${formatInt(Number(st.rowsChanged ?? 0))} alterados`;
    case "forecast":
      return `campeão: ${MODEL_LABELS[String(st.champion)] ?? st.champion ?? "–"} · MAE ${formatDecimal(Number(st.championMae ?? NaN), 2)}`;
    case "quality":
      return `${st.checks ?? 0} verificações · ${st.failedErrors ?? 0} erros · ${st.failedWarnings ?? 0} alertas`;
    default:
      return "";
  }
}

function LoadChart({ rows }: { rows: LoadDay[] }) {
  const c = useChartColors();
  const option = useMemo(
    () => ({
      ...baseOption(c),
      grid: { left: 8, right: 12, top: 34, bottom: 8, containLabel: true },
      legend: { ...baseOption(c).legend, data: ["Novos", "Revisados"] },
      tooltip: {
        ...baseOption(c).tooltip,
        trigger: "axis",
        axisPointer: { type: "shadow", shadowStyle: { color: c.surface2, opacity: 0.6 } },
        formatter: (params: { dataIndex: number }[]) => {
          const r = rows[params[0]?.dataIndex ?? 0];
          if (!r) return "";
          return [
            `<div style="font-weight:600;margin-bottom:6px">${formatDate(r.day)}</div>`,
            tooltipRow(c.series[0], "Novos", formatInt(r.rowsInserted)),
            tooltipRow(c.series[1], "Revisados", formatInt(r.rowsUpdated)),
            tooltipRow("transparent", "Recebidos", formatInt(r.rowsReceived)),
            tooltipRow("transparent", "Rejeitados", formatInt(r.rowsRejected)),
            tooltipRow("transparent", "Lotes", formatInt(r.batches)),
          ].join("");
        },
      },
      xAxis: categoryAxis(c, { data: rows.map((r) => formatDate(r.day)) }),
      yAxis: valueAxis(c, { type: "log", logBase: 10, min: 1, name: "eventos (log)", nameGap: 8 }),
      series: [
        { name: "Novos", type: "bar", data: rows.map((r) => r.rowsInserted || null), barMaxWidth: 18, itemStyle: { color: c.series[0], borderRadius: [4, 4, 0, 0] } },
        { name: "Revisados", type: "bar", data: rows.map((r) => r.rowsUpdated || null), barMaxWidth: 18, itemStyle: { color: c.series[1], borderRadius: [4, 4, 0, 0] } },
      ],
    }),
    [rows, c],
  );
  return <EChart option={option} height={300} ariaLabel="Eventos inseridos e revisados por dia" />;
}
