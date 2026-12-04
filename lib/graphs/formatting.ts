// ── Graph Builder — Institutional Formatting Standards ────────────────────────
// Derived from Goldman Sachs, JPMorgan, Evercore ISI, BofA, Wells Fargo research

import type { HouseStyle, ExhibitPrefix, ChartType } from "./types";

export interface StyleConfig {
  name: string;
  exhibitPrefix: ExhibitPrefix;
  colors: string[];        // chart series colors in order
  gridColor: string;
  axisColor: string;
  textColor: string;
  backgroundColor: string;
  sourceColor: string;
  captionSize: number;     // px
  fontFamily: string;
  titleStyle: "bold" | "semibold";
  chartBorder: boolean;
  legendPosition: "bottom" | "top" | "right";
  annotationStyle: "box" | "line" | "none";
}

export const STYLES: Record<HouseStyle, StyleConfig> = {
  crossasset: {
    name: "CrossAsset",
    exhibitPrefix: "Exhibit",
    colors: ["#0c1b38", "#2563eb", "#dc2626", "#16a34a", "#9333ea", "#ea580c", "#0891b2"],
    gridColor: "#e5e7eb",
    axisColor: "#6b7280",
    textColor: "#0c1b38",
    backgroundColor: "#ffffff",
    sourceColor: "#9ca3af",
    captionSize: 11,
    fontFamily: "'Inter', 'Helvetica Neue', sans-serif",
    titleStyle: "semibold",
    chartBorder: false,
    legendPosition: "bottom",
    annotationStyle: "line",
  },
  goldman_sachs: {
    name: "Goldman Sachs",
    exhibitPrefix: "Exhibit",
    colors: ["#003366", "#0066cc", "#cc0000", "#666666", "#006600", "#cc6600", "#660066"],
    gridColor: "#e0e0e0",
    axisColor: "#666666",
    textColor: "#000000",
    backgroundColor: "#ffffff",
    sourceColor: "#666666",
    captionSize: 10,
    fontFamily: "'Arial', sans-serif",
    titleStyle: "bold",
    chartBorder: true,
    legendPosition: "bottom",
    annotationStyle: "box",
  },
  jpmorgan: {
    name: "J.P. Morgan",
    exhibitPrefix: "Figure",
    colors: ["#003366", "#0070c0", "#808080", "#c00000", "#00b050", "#7030a0", "#ff6600"],
    gridColor: "#e8e8e8",
    axisColor: "#595959",
    textColor: "#000000",
    backgroundColor: "#ffffff",
    sourceColor: "#595959",
    captionSize: 10,
    fontFamily: "'Calibri', 'Arial', sans-serif",
    titleStyle: "bold",
    chartBorder: false,
    legendPosition: "bottom",
    annotationStyle: "line",
  },
  evercore: {
    name: "Evercore ISI",
    exhibitPrefix: "Figure",
    colors: ["#1d3461", "#4472c4", "#ed7d31", "#a9d18e", "#ffc000", "#70ad47", "#ff0000"],
    gridColor: "#dce6f1",
    axisColor: "#595959",
    textColor: "#1d3461",
    backgroundColor: "#ffffff",
    sourceColor: "#7f7f7f",
    captionSize: 10,
    fontFamily: "'Calibri', 'Arial', sans-serif",
    titleStyle: "bold",
    chartBorder: false,
    legendPosition: "bottom",
    annotationStyle: "none",
  },
  bofa: {
    name: "BofA Securities",
    exhibitPrefix: "Chart",
    colors: ["#e31837", "#333333", "#0070c0", "#808080", "#00b050", "#ff6600", "#7030a0"],
    gridColor: "#d9d9d9",
    axisColor: "#404040",
    textColor: "#000000",
    backgroundColor: "#ffffff",
    sourceColor: "#7f7f7f",
    captionSize: 10,
    fontFamily: "'Arial', sans-serif",
    titleStyle: "bold",
    chartBorder: false,
    legendPosition: "bottom",
    annotationStyle: "box",
  },
  wells_fargo: {
    name: "Wells Fargo",
    exhibitPrefix: "Exhibit",
    colors: ["#d71e28", "#ffcd00", "#003366", "#808080", "#00704a", "#ff6600", "#6600cc"],
    gridColor: "#e8e8e8",
    axisColor: "#595959",
    textColor: "#000000",
    backgroundColor: "#ffffff",
    sourceColor: "#595959",
    captionSize: 10,
    fontFamily: "'Calibri', 'Arial', sans-serif",
    titleStyle: "semibold",
    chartBorder: false,
    legendPosition: "bottom",
    annotationStyle: "line",
  },
};

export function getStyle(style: HouseStyle): StyleConfig {
  return STYLES[style] ?? STYLES.crossasset;
}

// ── Waterfall color logic ─────────────────────────────────────────────────────

export function waterfallColor(value: number, style: HouseStyle): string {
  const s = getStyle(style);
  if (value > 0) return s.colors[2] ?? "#16a34a"; // positive = green (3rd color)
  return s.colors[4] ?? "#dc2626";                // negative = red
}

// ── Y-axis tick formatting ────────────────────────────────────────────────────

export function formatTick(value: number, unit: string): string {
  if (unit === "%") return `${value.toFixed(1)}%`;
  if (unit === "$" || unit === "USD") {
    if (Math.abs(value) >= 1e12) return `$${(value / 1e12).toFixed(1)}T`;
    if (Math.abs(value) >= 1e9)  return `$${(value / 1e9).toFixed(1)}B`;
    if (Math.abs(value) >= 1e6)  return `$${(value / 1e6).toFixed(1)}M`;
    return `$${value.toFixed(0)}`;
  }
  if (unit === "bn" || unit === "B") {
    if (Math.abs(value) >= 1e3) return `${(value / 1e3).toFixed(1)}T`;
    return `${value.toFixed(1)}B`;
  }
  if (Math.abs(value) >= 1e9)  return `${(value / 1e9).toFixed(1)}B`;
  if (Math.abs(value) >= 1e6)  return `${(value / 1e6).toFixed(1)}M`;
  if (Math.abs(value) >= 1e3)  return `${(value / 1e3).toFixed(1)}K`;
  return value.toFixed(1);
}

// ── Chart type compatibility ──────────────────────────────────────────────────

export const CHART_TYPE_LABELS: Record<ChartType, string> = {
  line:        "Line Chart",
  area:        "Area Chart",
  bar:         "Bar Chart",
  bar_stacked: "Stacked Bar",
  combo:       "Combo (Bar + Line)",
  scatter:     "Scatter Plot",
  waterfall:   "Waterfall / Bridge",
  heatmap:     "Heat Map",
  dot_plot:    "Dot Plot",
};

// ── Source attribution formatter ──────────────────────────────────────────────

export function buildSourceText(sources: string[], style: HouseStyle): string {
  const prefix = style === "goldman_sachs"
    ? "Goldman Sachs Global Investment Research"
    : style === "jpmorgan"
    ? "J.P. Morgan Research"
    : style === "evercore"
    ? "Evercore ISI Research"
    : style === "bofa"
    ? "BofA Global Research"
    : style === "wells_fargo"
    ? "Wells Fargo Securities"
    : "CrossAsset Research";
  const dataStr = [...new Set(sources)].join(", ");
  return `Source: ${dataStr}${sources.length > 0 ? `, ${prefix}` : prefix}`;
}

// ── Exhibit caption formatter ─────────────────────────────────────────────────

export function buildCaption(prefix: ExhibitPrefix, number: number, title: string): string {
  return `${prefix} ${number}: ${title}`;
}

// ── Node color palette for flow diagrams ─────────────────────────────────────

export const FLOW_NODE_COLORS = {
  entity:   { bg: "#1e3a5f", text: "#ffffff", border: "#0c1b38" },
  process:  { bg: "#f0f4ff", text: "#1e3a5f", border: "#2563eb" },
  metric:   { bg: "#f0fdf4", text: "#14532d", border: "#16a34a" },
  decision: { bg: "#fef9c3", text: "#713f12", border: "#ca8a04" },
  external: { bg: "#faf5ff", text: "#581c87", border: "#9333ea" },
};

// ── Excel palette (mimics Excel 2016+ default theme) ─────────────────────────

export const EXCEL_COLORS = [
  "#4472C4", "#ED7D31", "#A5A5A5", "#FFC000",
  "#5B9BD5", "#70AD47", "#FF0000", "#7030A0",
];
