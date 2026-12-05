// Free-form chart spec: a chart described directly by its numbers (from a Note, a table, a sentence),
// or by live tickers resolved server-side. Rendered by components/graphs/FreeChart in the Substack house style.

export type FreeType = "bar" | "hbar" | "grouped" | "stacked" | "line" | "area" | "scatter" | "waterfall" | "dumbbell" | "stat";
export type FreeUnit = "%" | "$" | "x" | "bp" | "pp" | "";
export interface FreeSeries { name: string; values: (number | null)[] }
export interface FreeSpec {
  title: string; subtitle: string; source: string;
  type: FreeType; unit: FreeUnit; decimals: number;
  labels: string[];                 // categories, or x values (YYYY-MM-DD dates for time series), or x numbers for scatter
  series: FreeSeries[];
  highlight: string[];              // labels drawn in the accent colour
  refLine: number | null; refLabel: string;
  sort: "none" | "asc" | "desc";
  market: { refs: string[]; names: string[]; start: string; transform: "level" | "rebase100" | "pct" } | null;
}

export const FREE_TYPES: { id: FreeType; label: string }[] = [
  { id: "bar", label: "Columns" }, { id: "hbar", label: "Bars" }, { id: "grouped", label: "Grouped" }, { id: "stacked", label: "Stacked" },
  { id: "line", label: "Line" }, { id: "area", label: "Area" }, { id: "scatter", label: "Scatter" }, { id: "waterfall", label: "Waterfall" },
  { id: "dumbbell", label: "Before / after" }, { id: "stat", label: "Big numbers" },
];

export const emptySpec = (): FreeSpec => ({
  title: "", subtitle: "", source: "", type: "hbar", unit: "%", decimals: 1, labels: [], series: [{ name: "", values: [] }],
  highlight: [], refLine: null, refLabel: "", sort: "none", market: null,
});
