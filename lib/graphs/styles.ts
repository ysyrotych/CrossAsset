// House styles distilled from the sell-side reports in the research library:
// GS "Exhibit N:" bold black titles with navy series and grey source lines; JPM "Figure N:" with navy/blue/grey;
// BofA "Chart N:" with a red accent; Evercore ISI navy + Office blues; Wells Fargo red/gold.

import type { HouseStyle } from "./types";

export interface Style {
  name: string;
  label: "Exhibit" | "Figure" | "Chart";
  palette: string[];
  accent: string;          // exhibit label / top rule
  text: string;
  muted: string;
  grid: string;
  axis: string;
  font: string;
  topRule: number;         // px, 0 = none
  house: string;           // credited in the source line
}

const SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif";

export const STYLES: Record<HouseStyle, Style> = {
  crossasset: {
    name: "CrossAsset", label: "Exhibit",
    palette: ["#0c1b38", "#2f6fde", "#e09f3e", "#2a9d8f", "#c4433b", "#8a94a6", "#7b5ea7"],
    accent: "#2f6fde", text: "#0c1b38", muted: "#6b7280", grid: "#eceef2", axis: "#6b7280",
    font: "var(--font-sans), " + SANS, topRule: 0, house: "CrossAsset Research",
  },
  goldman: {
    name: "Goldman Sachs style", label: "Exhibit",
    palette: ["#0b2f5b", "#7399c6", "#a6a6a6", "#d29f13", "#4e8542", "#9e2a2b", "#5d4b8a"],
    accent: "#0b2f5b", text: "#000000", muted: "#595959", grid: "#e6e6e6", axis: "#404040",
    font: SANS, topRule: 0, house: "Goldman Sachs Global Investment Research (style)",
  },
  jpmorgan: {
    name: "J.P. Morgan style", label: "Figure",
    palette: ["#1f3864", "#5b9bd5", "#a5a5a5", "#c55a11", "#70ad47", "#7030a0", "#bf9000"],
    accent: "#1f3864", text: "#000000", muted: "#595959", grid: "#e8e8e8", axis: "#595959",
    font: SANS, topRule: 0, house: "J.P. Morgan (style)",
  },
  evercore: {
    name: "Evercore ISI style", label: "Figure",
    palette: ["#1d3461", "#4472c4", "#ed7d31", "#a5a5a5", "#ffc000", "#70ad47", "#264478"],
    accent: "#1d3461", text: "#1d3461", muted: "#7f7f7f", grid: "#dce6f1", axis: "#595959",
    font: SANS, topRule: 2, house: "Evercore ISI (style)",
  },
  bofa: {
    name: "BofA style", label: "Chart",
    palette: ["#012169", "#e31837", "#7f7f7f", "#0073cf", "#f2a900", "#00a5a5", "#5c2d91"],
    accent: "#e31837", text: "#000000", muted: "#6d6e71", grid: "#e1e1e1", axis: "#404040",
    font: SANS, topRule: 3, house: "BofA Global Research (style)",
  },
  wellsfargo: {
    name: "Wells Fargo style", label: "Exhibit",
    palette: ["#d71e28", "#ffcd41", "#3b3331", "#8a8a8a", "#00698c", "#5a469b", "#f26722"],
    accent: "#d71e28", text: "#141414", muted: "#5a5a5a", grid: "#e8e8e8", axis: "#5a5a5a",
    font: SANS, topRule: 2, house: "Wells Fargo Securities (style)",
  },
};

export const EXCEL = {
  palette: ["#4472C4", "#ED7D31", "#A5A5A5", "#FFC000", "#5B9BD5", "#70AD47", "#264478", "#9E480E"],
  font: "Calibri, Carlito, 'Segoe UI', Arial, sans-serif",
  text: "#595959", grid: "#D9D9D9", axis: "#BFBFBF",
};

// ── Number & date formatting shared by every renderer ────────────────────────

const trim = (x: string) => (x.includes(".") ? x.replace(/\.?0+$/, "") : x);

export function fmtValue(v: number, unit: string): string {
  if (!isFinite(v)) return "–";
  if (v === 0) return unit === "%" ? "0%" : unit.startsWith("$") ? "$0" : "0";
  const a = Math.abs(v);
  if (unit === "%" || unit === "pp") return `${trim(v.toFixed(a < 10 ? 1 : 0))}${unit === "%" ? "%" : "pp"}`;
  if (unit === "ratio") return trim(v.toFixed(a < 10 ? 2 : 1));
  const s = a >= 1e9 ? `${trim((v / 1e9).toFixed(1))}bn` : a >= 1e6 ? `${trim((v / 1e6).toFixed(1))}m` : a >= 1e4 ? `${(v / 1e3).toFixed(0)}k` : a >= 100 ? v.toFixed(0) : trim(v.toFixed(a < 10 ? 2 : 1));
  return unit.startsWith("$") ? `$${s}` : s;
}

export function timeTicks(min: number, max: number): { ticks: number[]; fmt: (t: number) => string } {
  const span = (max - min) / 86_400_000;
  const d0 = new Date(min);
  const ticks: number[] = [];
  const mon = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
  const yy = (t: number) => `'${String(new Date(t).getUTCFullYear()).slice(2)}`;
  if (span > 365 * 6) {
    const step = span > 365 * 25 ? 5 : span > 365 * 12 ? 2 : 1;
    for (let y = Math.ceil(d0.getUTCFullYear() / step) * step; ; y += step) { const t = Date.UTC(y, 0, 1); if (t > max) break; if (t >= min) ticks.push(t); }
    return { ticks, fmt: (t) => String(new Date(t).getUTCFullYear()) };
  }
  const stepM = span > 365 * 3 ? 6 : span > 365 * 1.5 ? 3 : span > 200 ? 2 : 1;
  for (let m = 0; ; m += 1) {
    const t = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + m, 1);
    if (t > max) break;
    if (t >= min && new Date(t).getUTCMonth() % stepM === 0) ticks.push(t);
  }
  return { ticks, fmt: (t) => `${mon(t)}${yy(t)}` };
}
