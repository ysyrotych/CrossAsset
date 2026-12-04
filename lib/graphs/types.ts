// ── Graph Builder — TypeScript types ─────────────────────────────────────────

export type DataSource = "FRED" | "YahooFinance" | "Finnhub" | "BLS" | "BEA" | "Custom";

export type ChartType =
  | "line"
  | "area"
  | "bar"
  | "bar_stacked"
  | "combo"       // bar + line dual axis
  | "scatter"
  | "waterfall"
  | "heatmap"
  | "dot_plot";   // point estimate with range

export type HouseStyle =
  | "crossasset"
  | "goldman_sachs"
  | "jpmorgan"
  | "evercore"
  | "bofa"
  | "wells_fargo";

export type ExhibitPrefix = "Exhibit" | "Figure" | "Chart";

// ── Data series (one source per series strictly) ──────────────────────────────

export interface DataSeriesRequest {
  id: string;             // unique within chart
  label: string;          // display label
  source: DataSource;
  series_id: string;      // FRED id, YF ticker, BLS series, etc.
  metric?: string;        // for YF: "close" | "volume" | "pe" | "eps" | ...
  transform?: "pct_change" | "indexed_100" | "yoy" | "none";
  axis: "left" | "right";
  chart_type_override?: ChartType; // for combo charts
  color?: string;         // optional override; house style supplies default
}

export interface DataPoint {
  date: string;
  value: number;
}

export interface ResolvedSeries extends DataSeriesRequest {
  data: DataPoint[];
  unit: string;           // "%" | "$" | "bn" | "index" | ...
  latest_value: number;
  latest_date: string;
  error?: string;
}

// ── Chart proposal (output from idea agent) ───────────────────────────────────

export interface ChartProposal {
  id: string;
  chart_type: ChartType;
  title: string;
  subtitle?: string;
  x_label: string;
  y_left_label: string;
  y_right_label?: string;
  series: DataSeriesRequest[];
  timeframe_years: number;
  rationale: string;      // why this chart supports the thesis
  insight: string;        // the "so what" — 1-2 sentences
  difficulty: "simple" | "moderate" | "complex";
  exhibit_number?: number;
}

// ── Fully built chart spec (output from research agent) ──────────────────────

export interface ChartSpec {
  proposal: ChartProposal;
  resolved_series: ResolvedSeries[];
  house_style: HouseStyle;
  exhibit_prefix: ExhibitPrefix;
  exhibit_number: number;
  final_title: string;
  final_subtitle?: string;
  source_text: string;    // "Source: FRED, Goldman Sachs Research"
  footnote?: string;
  annotations: ChartAnnotation[];
  insight_text: string;   // institutional commentary
  branding: BrandingOptions;
}

export interface ChartAnnotation {
  series_id: string;
  date: string;
  label: string;
  position: "top" | "bottom";
}

export interface BrandingOptions {
  show_footer: boolean;
  author_name: string;    // "Yulian Syrotych"
  firm_name: string;      // "CrossAsset"
  tagline: string;        // "Yulian Syrotych × CrossAsset"
  show_logo: boolean;
}

// ── Flow diagram types (Tab 3) ────────────────────────────────────────────────

export type FlowNodeType =
  | "entity"      // company, product, market
  | "process"     // action, step
  | "metric"      // KPI, number callout
  | "decision"    // yes/no branch
  | "external";   // external player (customer, supplier)

export interface FlowNode {
  id: string;
  type: FlowNodeType;
  label: string;
  sublabel?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
}

export interface FlowEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  style?: "solid" | "dashed" | "dotted";
  arrow: "forward" | "bidirectional" | "none";
}

export interface FlowDiagramSpec {
  title: string;
  subtitle?: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  layout: "left_right" | "top_down" | "radial";
  diagram_type: "business_model" | "supply_chain" | "decision_tree" | "org_chart" | "market_map" | "process_flow";
  source_text?: string;
  branding: BrandingOptions;
}

// ── Excel-style chart types (Tab 2) ──────────────────────────────────────────

export interface ExcelChartSpec {
  chart_type: "line" | "bar" | "bar_stacked" | "combo" | "scatter";
  title: string;
  series: DataSeriesRequest[];
  resolved_series?: ResolvedSeries[];
  show_data_table: boolean;
  show_legend: boolean;
  show_gridlines: boolean;
}

// ── API request/response shapes ───────────────────────────────────────────────

export interface IdeaRequest {
  idea: string;
  enabled_sources: DataSource[];
  house_style: HouseStyle;
  custom_data?: { name: string; rows: { date: string; value: number }[] }[];
}

export interface IdeaResponse {
  thesis_summary: string;
  timeframe: string;
  proposals: ChartProposal[];
  model_used: string;
}

export interface ResearchRequest {
  proposal: ChartProposal;
  house_style: HouseStyle;
  branding: BrandingOptions;
  custom_data?: { name: string; rows: { date: string; value: number }[] }[];
  user_feedback?: string;
}

export interface ResearchResponse {
  chart_spec: ChartSpec;
  model_used: string;
  tokens_used: number;
}

export interface FlowRequest {
  description: string;
  diagram_type: FlowDiagramSpec["diagram_type"];
  branding: BrandingOptions;
  document_text?: string;
}

export interface ExportRequest {
  chart_spec: ChartSpec;
  format: "excel" | "code";
}
