// Graph Builder — shared types. One ChartConfig drives every renderer, export and refinement.

export type Source = "FRED" | "Yahoo" | "Custom";
export type Freq = "D" | "W" | "M" | "Q";
export type ChartType = "line" | "area" | "bar" | "combo" | "scatter" | "snapshot" | "analog" | "seasonal" | "custom";
export type Transform = "level" | "rebase100" | "pct_from_start" | "yoy" | "drawdown" | "zscore";
export type Range = "6M" | "1Y" | "2Y" | "3Y" | "5Y" | "10Y" | "20Y" | "MAX";
export type HouseStyle = "crossasset" | "goldman" | "jpmorgan" | "evercore" | "bofa" | "wellsfargo";
export type SnapshotMetric = "total_return" | "cagr" | "volatility" | "max_drawdown" | "latest";

export interface SeriesDef {
  id: string;            // stable key inside the chart (s1, s2, …)
  source: Source;
  code: string;          // Yahoo ticker, FRED id, or custom dataset name
  label: string;
  axis: "left" | "right";
  render?: "line" | "bar" | "area";
  hidden?: boolean;      // fetched only to feed a derived series
  invert?: boolean;      // plot on an inverted axis (e.g. real yields vs gold)
  shift?: number;        // months to advance (+) or lag (−) the series in time — leading-indicator charts
}

export interface DerivedDef {
  id: string;
  label: string;
  op: "ratio" | "spread" | "corr";
  window?: number;       // months, for rolling correlation
  a: string;             // SeriesDef.id
  b: string;
  axis: "left" | "right";
}

export interface ChartOptions {
  recessions: boolean;
  endLabels: boolean;
  logScale: boolean;
  legend: "top" | "bottom" | "none";
  gridlines: boolean;
  bands?: boolean;       // historical mean ±1σ/±2σ reference lines
  // Value-axis limits in displayed units (e.g. -30 for −30%); null/undefined = auto. For rankings this is the bar axis.
  axisMin?: number | null;
  axisMax?: number | null;
  axisMinR?: number | null;
  axisMaxR?: number | null;
}

export interface Annotation { date: string; label: string }

export interface ChartConfig {
  title: string;
  chartType: ChartType;
  series: SeriesDef[];
  derived: DerivedDef[];
  range: Range;
  start?: string;        // YYYY-MM-DD; overrides range when set
  transform: Transform;
  currency: "native" | "USD";
  snapshotMetric?: SnapshotMetric;
  options: ChartOptions;
  annotations: Annotation[];
  events?: Annotation[];   // analog/event-study anchor dates
  eventWindow?: number;    // months after each event (analog)
}

export interface Point { t: number; v: number } // t = epoch ms (UTC midnight)

export interface ResolvedSeries {
  id: string;
  label: string;
  source: Source;
  code: string;
  axis: "left" | "right";
  render: "line" | "bar" | "area";
  unit: string;          // after transform
  currency: string | null;
  freq: Freq;
  points: Point[];
  derived: boolean;
  error?: string;
  emphasis?: "primary" | "muted" | "average";
}

export interface SeriesStats {
  id: string;
  label: string;
  first: number; firstDate: string;
  last: number; lastDate: string;
  change: number;        // % change over window (levels) or abs change (rates)
  cagr: number | null;
  vol: number | null;    // annualized, %
  maxDrawdown: number | null;
  high: number; highDate: string;
  low: number; lowDate: string;
}

export interface Fact { id: string; text: string }

export interface BuiltChart {
  config: ChartConfig;
  series: ResolvedSeries[];
  rows: Record<string, number | null>[]; // aligned frame: { t, [seriesId]: value }
  stats: SeriesStats[];
  facts: Fact[];
  subtitle: string;      // deterministic: units, transform, currency, frequency
  sourceLine: string;
  recessions: { start: number; end: number }[];
  snapshot?: { id: string; label: string; value: number }[];
  scatter?: { points: { x: number; y: number; t: number }[]; slope: number; intercept: number; r2: number };
  xKind: "time" | "offset" | "season";   // offset = days from event; season = day of year
  refLines: { y: number; label: string; axis: "left" | "right"; strong?: boolean }[];
  band?: { label: string };                // rows carry lo/hi keys for a range band
  warnings: string[];
  analysis?: AnalysisResult;   // chartType "custom": computed by the quant engine
  code?: string[];             // the Python that produced it (shown under "Method")
}

// Output of the code-execution quant engine. Numbers come from the program's stdout.
export interface AnalysisResult {
  kind: "bars" | "lines" | "scatter" | "table";
  headline: string; subtitle: string; unit: string;
  categories?: string[];
  x?: (string | number)[];
  xLabel?: string; yLabel?: string;
  series: { name: string; values: (number | null)[]; lo?: (number | null)[]; hi?: (number | null)[]; n?: (number | null)[]; x?: (number | null)[] }[];
  table?: { columns: string[]; rows: (string | number | null)[][] };
  refLines?: { y: number; label: string }[];
  facts: string[]; takeaways: string[]; method: string;
  task: string; refs: string[]; start: string;
}

export interface Commentary {
  headline: string;
  bullets: { text: string; facts: string[] }[];
  followUps: string[];
  model: string;
}

export interface Proposal {
  id: string;
  angle: string;         // why this view supports the thesis
  config: ChartConfig;
  preview: { id: string; label: string; points: [number, number][] }[]; // sparkline
  verified: boolean;
  warnings: string[];
  analysis?: { task: string; refs: string[]; start: string };   // computed exhibit (quant engine) instead of a series chart
}

export interface CustomDataset { name: string; points: Point[]; unit?: string }

export interface Branding { show: boolean; author: string; tagline: string; showLogo: boolean }

// ── Flows ─────────────────────────────────────────────────────────────────────

export type FlowKind = "business_model" | "value_chain" | "decision_tree" | "market_map" | "process" | "bridge";

export interface FlowNode { id: string; label: string; sub?: string; kind: "core" | "actor" | "asset" | "metric" | "risk" | "decision"; lane?: string }
export interface FlowEdge { from: string; to: string; label?: string; kind: "flow" | "money" | "risk" | "control" }
export interface BridgeStep { label: string; value: number; kind: "start" | "delta" | "subtotal" | "end" }

export interface FlowSpec {
  kind: FlowKind;
  title: string;
  subtitle: string;
  orientation: "LR" | "TB";
  nodes: FlowNode[];
  edges: FlowEdge[];
  groups: { name: string; items: { label: string; sub?: string }[] }[]; // market map
  bridge: BridgeStep[];
  unit: string;
  takeaway: string;
  source: string;
}

// ── User-added exhibit elements (display layer; survive rebuilds and copilot edits) ──
export type ChartElement =
  | { id: string; kind: "hline"; y: number; label: string; axis: "left" | "right" }
  | { id: string; kind: "vline"; date: string; label: string }
  | { id: string; kind: "shade"; from: string; to: string; label: string }
  | { id: string; kind: "note"; text: string; x: number; y: number }          // x,y = fractions of the plot box; draggable
  | { id: string; kind: "ma"; series: string; months: number }
  | { id: string; kind: "trend"; series: string }
  | { id: string; kind: "avg"; series: string };
