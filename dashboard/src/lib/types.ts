// Contratos da API. Os nomes seguem as colunas das funções mart.* em camelCase.

export type Grain = "day" | "week" | "month" | "quarter" | "year";

export interface CatalogSummary {
  events: number;
  firstEvent: string;
  lastEvent: string;
  lastRevision: string;
  minMagnitude: number;
  maxMagnitude: number;
  regions: number;
  declusteredEvents: number;
  mainshocks: number;
  refreshedAt: string;
}

export interface RegionOption {
  regionId: number;
  name: string;
  events: number;
  m6Plus: number;
  maxMagnitude: number;
}

export interface Meta {
  summary: CatalogSummary | null;
  regions: RegionOption[];
}

export interface Kpis {
  events: number;
  m6Plus: number;
  m7Plus: number;
  energyJoules: number;
  medianDepthKm: number | null;
  mainshockPct: number | null;
  maxEventId: string | null;
  maxMagnitude: number | null;
  maxPlace: string | null;
  maxTime: string | null;
  prevEvents: number | null;
  prevM6Plus: number | null;
}

export interface DepthClassRow {
  depthClass: string;
  events: number;
  pct: number;
  avgMagnitude: number;
}

export interface TopRegion {
  regionId: number;
  name: string;
  events: number;
  m6Plus: number;
  maxMagnitude: number;
  energyPct: number | null;
  rank: number;
}

export interface QuakePoint {
  eventId: string;
  eventTime: string;
  latitude: number;
  longitude: number;
  depthKm: number | null;
  magnitude: number;
  place: string;
  region: string;
  isMainshock: boolean | null;
}

export interface Overview {
  kpis: Kpis;
  depth: DepthClassRow[];
  regions: TopRegion[];
  strongest: QuakePoint[];
}

export interface ActivityRow {
  period: string;
  events: number;
  m5Plus: number;
  m6Plus: number;
  m7Plus: number;
  maxMagnitude: number | null;
  energyJoules: number;
  rollingAvg: number | null;
  changePct: number | null;
}

export interface CalendarCell {
  year: number;
  month: number;
  events: number;
  maxMagnitude: number;
}

export interface DensityCell {
  latitude: number;
  longitude: number;
  events: number;
  maxMagnitude: number;
}

export interface GutenbergRichterFit {
  mc: number | null;
  bValue: number | null;
  bStd: number | null;
  aValue: number | null;
  nEvents: number;
  nAboveMc: number;
}

export interface MagnitudeBin {
  magnitude: number;
  events: number;
  cumulative: number;
}

export interface BValueYear {
  year: number;
  nEvents: number;
  bValue: number;
  bStd: number;
}

export interface ExceedanceRow {
  magnitude: number;
  events: number;
  annualRate: number | null;
  returnPeriodYears: number | null;
  p1y: number | null;
  p10y: number | null;
  p50y: number | null;
}

export interface DepthBin {
  depthFrom: number;
  depthTo: number;
  depthClass: string;
  events: number;
  avgMagnitude: number;
}

export interface Seismology {
  fit: GutenbergRichterFit;
  distribution: MagnitudeBin[];
  bValues: BValueYear[];
  exceedance: ExceedanceRow[];
  depthProfile: DepthBin[];
}

export interface EventRow {
  eventId: string;
  eventTime: string;
  latitude: number;
  longitude: number;
  depthKm: number | null;
  magnitude: number;
  magType: string | null;
  place: string;
  region: string;
  depthClass: string | null;
  reviewStatus: string | null;
  isMainshock: boolean | null;
}

export interface EventsPage {
  rows: EventRow[];
  total: number;
}

export interface TrainingRun {
  trainingRunId: number;
  trainedAt: string;
  minMagnitude: number;
  mainshocksOnly: boolean;
  seriesStart: string;
  seriesEnd: string;
  horizonMonths: number;
  cvFolds: number;
  cvHorizon: number;
  intervalLevel: number;
  champion: string;
}

export interface ModelScore {
  model: string;
  rank: number;
  mae: number;
  rmse: number;
  mase: number | null;
  coverage: number | null;
  intervalScore: number | null;
  fitSeconds: number | null;
}

export interface SeriesPoint {
  month: string;
  actual: number;
}

export interface PredictionPoint {
  model: string;
  month: string;
  predicted: number;
  lower: number | null;
  upper: number | null;
  fold?: number;
  actual?: number;
}

export interface ForecastData {
  run: TrainingRun | null;
  scores: ModelScore[];
  series: SeriesPoint[];
  backtest: PredictionPoint[];
  forecast: PredictionPoint[];
}

export interface PipelineRun {
  runId: number;
  pipeline: string;
  status: "running" | "success" | "failed";
  startedAt: string;
  finishedAt: string | null;
  durationSeconds: number | null;
  stats: Record<string, unknown>;
  error: string | null;
  orchestratorRunId: string | null;
}

export interface QualityCheck {
  checkName: string;
  severity: "error" | "warn";
  passed: boolean;
  observed: number | null;
  threshold: number | null;
  details: string | null;
  checkedAt: string;
}

export interface LoadDay {
  day: string;
  batches: number;
  rowsReceived: number;
  rowsInserted: number;
  rowsUpdated: number;
  rowsRejected: number;
}

export interface PipelineData {
  summary: CatalogSummary | null;
  quality: QualityCheck[];
  runs: PipelineRun[];
  loads: LoadDay[];
}
