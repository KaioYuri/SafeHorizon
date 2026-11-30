import type { Filters } from "@/lib/filters";
import type {
  ActivityRow,
  BValueYear,
  CalendarCell,
  CatalogSummary,
  DensityCell,
  DepthBin,
  DepthClassRow,
  EventRow,
  ExceedanceRow,
  ForecastData,
  GutenbergRichterFit,
  Grain,
  Kpis,
  LoadDay,
  MagnitudeBin,
  ModelScore,
  PipelineRun,
  PredictionPoint,
  QualityCheck,
  QuakePoint,
  RegionOption,
  SeriesPoint,
  TopRegion,
  TrainingRun,
} from "@/lib/types";

import type postgres from "postgres";

import { sql } from "./db";

// O filtro vai inteiro como um único parâmetro jsonb; quem interpreta é o SQL.
// sql.json() envia o objeto já serializado uma única vez: passar uma string
// pronta faria o driver codificá-la de novo, e o banco receberia um escalar.
const json = (filters: Filters) => sql().json(filters as Parameters<postgres.Sql["json"]>[0]);

export async function catalogSummary() {
  const [row] = await sql()<CatalogSummary[]>`SELECT * FROM mart.catalog_summary`;
  return row ?? null;
}

export function regionOptions() {
  return sql()<RegionOption[]>`
    SELECT region_id, name, events, m6_plus, max_magnitude
    FROM mart.region_catalog
    ORDER BY events DESC, name
  `;
}

export async function kpis(filters: Filters) {
  const [row] = await sql()<Kpis[]>`SELECT * FROM mart.overview_kpis(${json(filters)}::jsonb)`;
  return row!;
}

export function depthClasses(filters: Filters) {
  return sql()<DepthClassRow[]>`SELECT * FROM mart.depth_class_breakdown(${json(filters)}::jsonb)`;
}

export function topRegions(filters: Filters, limit: number) {
  return sql()<TopRegion[]>`SELECT * FROM mart.top_regions(${json(filters)}::jsonb, ${limit})`;
}

export function mapEvents(filters: Filters, limit: number) {
  return sql()<QuakePoint[]>`SELECT * FROM mart.map_events(${json(filters)}::jsonb, ${limit})`;
}

export function densityGrid(filters: Filters, cell: number) {
  return sql()<DensityCell[]>`SELECT * FROM mart.density_grid(${json(filters)}::jsonb, ${cell})`;
}

export function activity(filters: Filters, grain: Grain) {
  return sql()<ActivityRow[]>`SELECT * FROM mart.activity_series(${json(filters)}::jsonb, ${grain})`;
}

export function calendar(filters: Filters) {
  return sql()<CalendarCell[]>`SELECT * FROM mart.calendar_matrix(${json(filters)}::jsonb)`;
}

export async function gutenbergRichter(filters: Filters) {
  const [row] = await sql()<GutenbergRichterFit[]>`SELECT * FROM mart.gutenberg_richter(${json(filters)}::jsonb)`;
  return row!;
}

export function magnitudeDistribution(filters: Filters) {
  return sql()<MagnitudeBin[]>`SELECT * FROM mart.magnitude_distribution(${json(filters)}::jsonb)`;
}

export function bValueSeries(filters: Filters) {
  return sql()<BValueYear[]>`SELECT * FROM mart.b_value_series(${json(filters)}::jsonb)`;
}

export function exceedance(filters: Filters) {
  return sql()<ExceedanceRow[]>`SELECT * FROM mart.exceedance(${json(filters)}::jsonb)`;
}

export function depthProfile(filters: Filters) {
  return sql()<DepthBin[]>`SELECT * FROM mart.depth_profile(${json(filters)}::jsonb)`;
}

export const EVENT_SORTS = ["event_time", "magnitude", "depth_km", "region", "place"] as const;
export type EventSort = (typeof EVENT_SORTS)[number];

export async function eventsPage(filters: Filters, sort: EventSort, desc: boolean, limit: number, offset: number) {
  const rows = await sql()<(EventRow & { totalCount: number })[]>`
    SELECT * FROM mart.events_page(${json(filters)}::jsonb, ${sort}, ${desc}, ${limit}, ${offset})
  `;
  return {
    rows: rows.map(({ totalCount, ...row }) => row),
    // Página além do fim volta vazia; aí o total precisa de uma contagem própria.
    total: rows[0]?.totalCount ?? (offset > 0 ? await countEvents(filters) : 0),
  };
}

async function countEvents(filters: Filters) {
  const [row] = await sql()<{ count: number }[]>`
    SELECT count(*) FROM mart.filtered_events(${json(filters)}::jsonb)
  `;
  return row?.count ?? 0;
}

export function exportEvents(filters: Filters, limit: number) {
  return sql()<(EventRow & { totalCount: number })[]>`
    SELECT * FROM mart.events_page(${json(filters)}::jsonb, 'event_time', true, ${limit}, 0)
  `;
}

export async function forecast(): Promise<ForecastData> {
  const db = sql();
  const [run] = await db<TrainingRun[]>`SELECT * FROM ml.latest_run`;
  if (!run) return { run: null, scores: [], series: [], backtest: [], forecast: [] };
  const id = run.trainingRunId;

  const [scores, series, backtest, future] = await Promise.all([
    db<ModelScore[]>`
      SELECT model, rank, mae, rmse, mase, coverage, interval_score, fit_seconds
      FROM ml.model_score WHERE training_run_id = ${id} ORDER BY rank
    `,
    db<SeriesPoint[]>`
      SELECT month, actual FROM ml.training_series WHERE training_run_id = ${id} ORDER BY month
    `,
    db<PredictionPoint[]>`
      SELECT model, fold, month, actual, predicted, lower, upper
      FROM ml.backtest_prediction WHERE training_run_id = ${id} ORDER BY model, month
    `,
    db<PredictionPoint[]>`
      SELECT model, month, predicted, lower, upper
      FROM ml.forecast WHERE training_run_id = ${id} ORDER BY model, month
    `,
  ]);
  return { run, scores, series, backtest, forecast: future };
}

export function qualityChecks() {
  return sql()<QualityCheck[]>`
    SELECT check_name, severity, passed, observed, threshold, details, checked_at
    FROM ops.latest_quality
    ORDER BY passed, severity, check_name
  `;
}

export function pipelineRuns(limit: number) {
  return sql()<PipelineRun[]>`
    SELECT run_id, pipeline, status, started_at, finished_at,
           extract(epoch FROM coalesce(finished_at, now()) - started_at)::double precision AS duration_seconds,
           stats, error, orchestrator_run_id
    FROM ops.pipeline_run
    ORDER BY started_at DESC
    LIMIT ${limit}
  `;
}

export function loadActivity(days: number) {
  return sql()<LoadDay[]>`
    SELECT day, batches, rows_received, rows_inserted, rows_updated, rows_rejected
    FROM ops.load_activity
    WHERE day > (now() AT TIME ZONE 'UTC')::date - ${days}::integer
    ORDER BY day
  `;
}
