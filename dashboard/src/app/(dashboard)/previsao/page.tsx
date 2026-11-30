"use client";

import { Trophy } from "lucide-react";
import { useState } from "react";

import { ForecastChart } from "@/components/charts/forecast-chart";
import { MODEL_SLOT } from "@/components/charts/theme";
import { KpiCard } from "@/components/ui/kpi-card";
import { Panel, PanelMessage } from "@/components/ui/panel";
import { Segmented } from "@/components/ui/segmented";
import { useApi } from "@/lib/api";
import {
  MODEL_LABELS,
  formatDate,
  formatDecimal,
  formatDuration,
  formatInt,
  formatMonth,
  formatPercent,
  formatRelative,
} from "@/lib/format";
import type { ForecastData, ModelScore } from "@/lib/types";

export default function ForecastPage() {
  const q = useApi<ForecastData>("forecast");
  const [chosen, setChosen] = useState<string | null>(null);
  const data = q.data;
  const run = data?.run;

  if (q.error) return <PanelMessage tone="error" icon>{q.error.message}</PanelMessage>;
  if (data && !run) {
    return (
      <PanelMessage>
        Nenhum modelo treinado ainda. Rode a DAG <code className="mx-1">seismic_modeling</code> ou
        <code className="mx-1">safehorizon train</code>.
      </PanelMessage>
    );
  }

  const model = chosen ?? run?.champion ?? "climatology";
  const champion = data?.scores.find((s) => s.model === run?.champion);
  const baseline = data?.scores.find((s) => s.model === "climatology");
  const skill = champion && baseline && baseline.mae > 0 ? 1 - champion.mae / baseline.mae : null;
  const next = data?.forecast.find((p) => p.model === model);
  const yearAhead = data?.forecast.filter((p) => p.model === model).slice(0, 12);
  const yearTotal = yearAhead?.reduce((sum, p) => sum + p.predicted, 0);

  return (
    <div className="mx-auto max-w-[1600px] space-y-4">
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Resumo do modelo">
        <KpiCard
          label="Modelo campeão"
          value={run ? MODEL_LABELS[run.champion] ?? run.champion : "–"}
          hint={run ? `treinado ${formatRelative(run.trainedAt)}` : undefined}
          loading={q.isLoading}
        />
        <KpiCard
          label="Erro médio (MAE)"
          value={champion ? `${formatDecimal(champion.mae, 1)} eventos/mês` : "–"}
          hint={
            run?.champion === "climatology"
              ? "nenhum modelo superou o baseline"
              : skill !== null
                ? `${formatPercent(skill * 100)} melhor que a climatologia`
                : undefined
          }
          loading={q.isLoading}
        />
        <KpiCard
          label={next ? `Previsão para ${formatMonth(`${next.month}T00:00:00Z`)}` : "Próximo mês"}
          value={next ? formatDecimal(next.predicted, 0) : "–"}
          hint={next?.lower != null && next.upper != null ? `entre ${formatInt(next.lower)} e ${formatInt(next.upper)}` : undefined}
          loading={q.isLoading}
        />
        <KpiCard
          label="Próximos 12 meses"
          value={yearTotal !== undefined ? formatInt(yearTotal) : "–"}
          hint={run ? `choques principais M${formatDecimal(run.minMagnitude)}+` : undefined}
          loading={q.isLoading}
        />
      </section>

      <Panel
        title="Taxa mensal de terremotos"
        subtitle={
          run
            ? `Choques principais M${formatDecimal(run.minMagnitude)}+ no planeta, ${formatDate(run.seriesStart)} a ${formatDate(run.seriesEnd)}. Tracejado: previsões do backtest.`
            : undefined
        }
        loading={q.isLoading}
        actions={
          data && (
            <Segmented
              label="Modelo exibido"
              value={model}
              onChange={setChosen}
              options={data.scores.map((s) => ({ value: s.model, label: MODEL_LABELS[s.model] ?? s.model }))}
            />
          )
        }
      >
        {data && run && (
          <ForecastChart
            series={data.series}
            backtest={data.backtest}
            forecast={data.forecast}
            model={model}
            level={run.intervalLevel}
          />
        )}
      </Panel>

      <div className="grid gap-4 xl:grid-cols-5">
        <Panel
          className="xl:col-span-3"
          title="Placar da validação cruzada"
          subtitle={
            run
              ? `Origem móvel: ${run.cvFolds} dobras de ${run.cvHorizon} meses. Ordenado pelo MAE; clique para ver o modelo no gráfico.`
              : undefined
          }
          loading={q.isLoading}
          expandable={false}
        >
          {data && run && (
            <Leaderboard scores={data.scores} champion={run.champion} level={run.intervalLevel} selected={model} onSelect={setChosen} />
          )}
        </Panel>
        <Panel className="xl:col-span-2" title="Como ler" expandable={false}>
          <div className="space-y-3 text-sm leading-relaxed text-fg-2">
            <p>
              A série é a contagem mensal de <strong className="text-fg">choques principais</strong>: réplicas
              ficam de fora pelo declustering, porque não são eventos independentes.
            </p>
            <p>
              Cada modelo é avaliado como seria usado de verdade: treina só com o passado de cada origem e
              prevê os meses seguintes. O campeão é o de menor erro absoluto médio.
            </p>
            <p>
              Se a <strong className="text-fg">climatologia</strong> (média dos últimos 5 anos) vence, isso é um
              resultado, não uma falha: a taxa global de choques principais se comporta quase como um processo
              de Poisson estacionário, e nenhum modelo extrai sinal de onde ele não existe.
            </p>
            <p className="text-xs text-muted">
              MASE &lt; 1 indica erro menor que o do passeio aleatório. A cobertura mostra quantos meses reais
              caíram dentro do intervalo previsto; o ideal é ficar perto do nível nominal.
            </p>
          </div>
        </Panel>
      </div>
    </div>
  );
}

function Leaderboard({
  scores,
  champion,
  level,
  selected,
  onSelect,
}: {
  scores: ModelScore[];
  champion: string;
  level: number;
  selected: string;
  onSelect: (model: string) => void;
}) {
  const nominal = level * 100;
  return (
    <div className="overflow-x-auto">
      <table className="tnum w-full text-sm">
        <thead className="text-left text-xs text-muted">
          <tr>
            <th className="pb-2 font-medium">#</th>
            <th className="pb-2 font-medium">Modelo</th>
            <th className="pb-2 text-right font-medium">MAE</th>
            <th className="pb-2 text-right font-medium">RMSE</th>
            <th className="pb-2 text-right font-medium">MASE</th>
            <th className="pb-2 text-right font-medium" title={`Nominal: ${formatPercent(nominal, 0)}`}>
              Cobertura
            </th>
            <th className="pb-2 text-right font-medium" title="Interval score (Gneiting & Raftery, 2007): menor é melhor">
              Interval score
            </th>
            <th className="pb-2 text-right font-medium">Ajuste</th>
          </tr>
        </thead>
        <tbody>
          {scores.map((s) => {
            const coverage = s.coverage !== null ? s.coverage * 100 : null;
            const coverageOff = coverage !== null && Math.abs(coverage - nominal) > 10;
            return (
              <tr
                key={s.model}
                onClick={() => onSelect(s.model)}
                className={`cursor-pointer border-t border-line hover:bg-surface-2 ${selected === s.model ? "bg-surface-2" : ""}`}
              >
                <td className="py-2 text-muted">{s.rank}</td>
                <td className="py-2">
                  <span className="flex items-center gap-2">
                    <span className="size-2.5 rounded-sm" style={{ background: `var(--series-${(MODEL_SLOT[s.model] ?? 0) + 1})` }} aria-hidden />
                    {MODEL_LABELS[s.model] ?? s.model}
                    {s.model === champion && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-ink px-1.5 py-0.5 text-[10px] font-medium text-on-ink">
                        <Trophy size={10} aria-hidden /> campeão
                      </span>
                    )}
                  </span>
                </td>
                <td className="py-2 text-right font-semibold">{formatDecimal(s.mae, 2)}</td>
                <td className="py-2 text-right">{formatDecimal(s.rmse, 2)}</td>
                <td className="py-2 text-right">{formatDecimal(s.mase, 3)}</td>
                <td className={`py-2 text-right ${coverageOff ? "font-semibold text-critical" : ""}`}>
                  {formatPercent(coverage, 0)}
                  {coverageOff && <span className="sr-only"> (longe do nominal)</span>}
                </td>
                <td className="py-2 text-right">{formatDecimal(s.intervalScore, 1)}</td>
                <td className="py-2 text-right text-fg-2">{formatDuration(s.fitSeconds)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-muted">
        Cobertura em vermelho: mais de 10 pontos longe dos {formatPercent(nominal, 0)} nominais, ou seja, o
        intervalo do modelo não é confiável.
      </p>
    </div>
  );
}
