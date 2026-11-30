"use client";

import { BValueChart, DepthProfileChart, GutenbergRichterChart } from "@/components/charts/seismology-charts";
import { KpiCard } from "@/components/ui/kpi-card";
import { Panel } from "@/components/ui/panel";
import { useFilteredApi } from "@/lib/api";
import {
  formatDecimal,
  formatInt,
  formatProbability,
  formatYears,
} from "@/lib/format";
import type { ExceedanceRow, Seismology } from "@/lib/types";

export default function SeismologyPage() {
  const q = useFilteredApi<Seismology>("seismology");
  const fit = q.data?.fit;
  const empty = fit?.nEvents === 0;
  const state = { loading: q.isLoading, refreshing: q.isPlaceholderData, error: q.error, empty };

  return (
    <div className="mx-auto max-w-[1600px] space-y-4">
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Parâmetros de Gutenberg–Richter">
        <KpiCard
          label="Valor b"
          value={fit?.bValue != null ? `${formatDecimal(fit.bValue, 2)} ± ${formatDecimal(fit.bStd, (fit.bStd ?? 0) < 0.01 ? 3 : 2)}` : "–"}
          hint="≈ 1 na maioria das regiões tectônicas"
          loading={q.isLoading}
        />
        <KpiCard
          label="Magnitude de completude (Mc)"
          value={fit?.mc != null ? `M${formatDecimal(fit.mc)}` : "–"}
          hint="curvatura máxima + 0,2"
          loading={q.isLoading}
        />
        <KpiCard
          label="Valor a"
          value={fit?.aValue != null ? formatDecimal(fit.aValue, 2) : "–"}
          hint="log₁₀ de N(≥0) no período"
          loading={q.isLoading}
        />
        <KpiCard
          label="Eventos no ajuste"
          value={formatInt(fit?.nAboveMc)}
          hint={fit ? `de ${formatInt(fit.nEvents)} no filtro (≥ Mc)` : undefined}
          loading={q.isLoading}
        />
      </section>

      <div className="grid gap-4 xl:grid-cols-5">
        <Panel
          className="xl:col-span-3"
          title="Lei de Gutenberg–Richter"
          subtitle="log₁₀ N(≥M) = a − bM. Abaixo de Mc o catálogo está incompleto e a curva se achata."
          table={q.data && <DistributionTable bins={q.data.distribution} />}
          {...state}
        >
          {q.data && fit && <GutenbergRichterChart bins={q.data.distribution} fit={fit} />}
        </Panel>
        <Panel
          className="xl:col-span-2"
          title="Probabilidade de ocorrência"
          subtitle="Pelo menos um evento ≥ M, por Poisson com a taxa média do período"
          expandable={false}
          {...state}
        >
          {q.data && <ExceedanceTable rows={q.data.exceedance} />}
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-5">
        <Panel
          className="xl:col-span-3"
          title="Valor b ao longo do tempo"
          subtitle="Anos com pelo menos 50 eventos acima de Mc. A faixa mostra ±1σ (Shi & Bolt, 1982)."
          {...state}
          empty={empty || q.data?.bValues.length === 0}
        >
          {q.data && <BValueChart rows={q.data.bValues} />}
        </Panel>
        <Panel className="xl:col-span-2" title="Perfil de profundidade" subtitle="Eventos a cada 20 km, em escala log" {...state}>
          {q.data && <DepthProfileChart rows={q.data.depthProfile} />}
        </Panel>
      </div>

      <p className="text-xs leading-relaxed text-muted">
        O valor b sai por máxima verossimilhança (Aki, 1965), com a correção de bin de Utsu (1966). As
        probabilidades supõem eventos independentes com taxa constante; réplicas violam essa hipótese, então
        ative <em>Só choques principais</em> no painel de filtros para uma estimativa mais honesta. Nada aqui
        prevê terremotos individuais.
      </p>
    </div>
  );
}

function ExceedanceTable({ rows }: { rows: ExceedanceRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="tnum w-full whitespace-nowrap text-sm">
        <thead className="text-xs text-muted">
          <tr className="text-right [&>th]:pb-2 [&>th]:pl-3 [&>th]:font-medium">
            <th className="!pl-0 text-left">Limiar</th>
            <th>Por ano</th>
            <th>Retorno</th>
            <th>1 ano</th>
            <th>10 anos</th>
            <th>50 anos</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.magnitude} className="border-t border-line text-right [&>td]:py-2 [&>td]:pl-3">
              <td className="!pl-0 text-left font-semibold">M{formatDecimal(r.magnitude)}+</td>
              <td>{r.annualRate !== null ? formatDecimal(r.annualRate, r.annualRate < 10 ? 2 : 0) : "–"}</td>
              <td className="text-fg-2">{formatYears(r.returnPeriodYears)}</td>
              <td className="font-medium">{formatProbability(r.p1y)}</td>
              <td>{formatProbability(r.p10y)}</td>
              <td>{formatProbability(r.p50y)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DistributionTable({ bins }: { bins: Seismology["distribution"] }) {
  return (
    <table className="tnum w-full text-xs">
      <thead className="sticky top-0 bg-surface text-left text-muted">
        <tr>
          <th className="py-1.5 font-medium">Magnitude</th>
          <th className="py-1.5 text-right font-medium">Eventos</th>
          <th className="py-1.5 text-right font-medium">N(≥M)</th>
        </tr>
      </thead>
      <tbody>
        {bins.map((b) => (
          <tr key={b.magnitude} className="border-t border-line">
            <td className="py-1.5">{formatDecimal(b.magnitude)}</td>
            <td className="py-1.5 text-right">{formatInt(b.events)}</td>
            <td className="py-1.5 text-right">{formatInt(b.cumulative)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
