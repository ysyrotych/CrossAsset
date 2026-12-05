// Free-form chart brain: text → FreeSpec (numbers exactly as written), instruction → edited FreeSpec, and
// live-ticker specs resolved to real Yahoo data through the Graph Builder's data layer.

import { z } from "zod";
import { fetchRaw } from "./data";
import { PLANNER_MODEL, WRITER_MODEL, structured, type Usage } from "./llm";
import type { FreeSpec } from "./freeform-types";

export const FreeSpecZ = z.object({
  title: z.string().describe("Message title, sentence case, states the takeaway (e.g. 'Only two of the Magnificent Seven are beating the S&P 500')"),
  subtitle: z.string().describe("What is measured, units and period, e.g. 'Year-to-date total return, %, as of Dec 4, 2026'"),
  source: z.string().describe("'Source: …' one short sentence naming the data origin"),
  type: z.enum(["bar", "hbar", "grouped", "stacked", "line", "area", "scatter", "waterfall", "dumbbell", "stat"]).describe("hbar for ranked categories/long names; bar for few categories or time buckets; grouped/stacked for several series per category; line/area for time series; scatter for x-vs-y (labels = x values); waterfall for bridges; dumbbell for before→after (2 series); stat for 1–4 headline numbers"),
  unit: z.enum(["%", "$", "x", "bp", "pp", ""]),
  decimals: z.number().int(),
  labels: z.array(z.string()),
  series: z.array(z.object({ name: z.string(), values: z.array(z.number().nullable()) })).describe("Each values array aligned with labels"),
  highlight: z.array(z.string()).describe("Labels to emphasise (the point of the chart), may be empty"),
  refLine: z.number().nullable().describe("A reference value (e.g. the S&P 500 return to beat, or 0), null if none"),
  refLabel: z.string(),
  sort: z.enum(["none", "asc", "desc"]),
  market: z.object({
    refs: z.array(z.string()).describe("Yahoo tickers, e.g. ['^VIX','^GSPC'] — the server fetches real daily history"),
    names: z.array(z.string()), start: z.string().describe("YYYY-MM-DD"),
    transform: z.enum(["level", "rebase100", "pct"]),
  }).nullable().describe("ONLY for line/area time series of tradable tickers that should use real price history; then labels/series may be empty. null otherwise"),
});

export const FREE_RULES = `Chart craft (sell-side house style): one message per chart; title states the takeaway; percentages as plain numbers in % units (32 means 32%); rank categories (sort desc) unless order is meaningful (time); highlight only what the text emphasises; use refLine for a benchmark the categories are compared with. Never invent numbers: every value must appear in the supplied text/data. If the text implies a time series of market prices you don't have, use "market" with Yahoo tickers instead of inventing points.`;

export async function freeFromText(text: string, hint: string) {
  const { data, usage } = await structured(WRITER_MODEL,
    `You turn text (a Substack Note, a table, a paragraph, a list of numbers) into one publication-ready chart spec.\n\n${FREE_RULES}`,
    `TEXT:\n${text.slice(0, 30000)}${hint ? `\n\nWHAT THE USER WANTS: ${hint}` : ""}`, FreeSpecZ, "low", 4000);
  return { spec: data as FreeSpec, usage: [usage] as Usage[] };
}

export async function freeRefine(spec: FreeSpec, instruction: string) {
  const { data, usage } = await structured(PLANNER_MODEL,
    `Edit a chart spec exactly as instructed. Keep everything else unchanged. Never invent data; values may only change when the user supplies them or asks for a computation on existing values (sort, difference, share).\n\n${FREE_RULES}`,
    `SPEC:\n${JSON.stringify(spec)}\n\nINSTRUCTION: ${instruction}`, FreeSpecZ, "low", 4000);
  return { spec: data as FreeSpec, usage: [usage] as Usage[] };
}

// Live tickers → weekly points (≤ 260) on a common calendar.
export async function resolveMarket(spec: FreeSpec): Promise<FreeSpec> {
  const m = spec.market;
  if (!m?.refs.length) return spec;
  const start = Date.parse(`${/^\d{4}-\d{2}-\d{2}$/.test(m.start) ? m.start : "2021-01-01"}T00:00:00Z`);
  const raws = await Promise.all(m.refs.slice(0, 6).map((r) => fetchRaw("Yahoo", r.replace(/^Yahoo:/, ""), start, [], "1d").catch(() => null)));
  const ok = raws.map((r, i) => ({ r, name: m.names[i] || m.refs[i] })).filter((x) => x.r && x.r.points.length > 5);
  if (!ok.length) return { ...spec, market: null };
  const dates = [...new Set(ok.flatMap((x) => x.r!.points.map((p) => p.t)))].sort((a, b) => a - b);
  const step = Math.max(1, Math.ceil(dates.length / 260));
  const grid = dates.filter((_, i) => i % step === 0 || i === dates.length - 1);
  const series = ok.map(({ r, name }) => {
    const pts = r!.points; let j = 0, last: number | null = null;
    const vals = grid.map((t) => { while (j < pts.length && pts[j].t <= t) last = pts[j++].v; return last; });
    const base = vals.find((v) => v != null) ?? 1;
    return { name, values: vals.map((v) => (v == null ? null : m.transform === "rebase100" ? +(100 * v / base).toFixed(2) : m.transform === "pct" ? +(100 * (v / base - 1)).toFixed(2) : +v.toFixed(2))) };
  });
  const unit = m.transform === "pct" ? "%" : m.transform === "rebase100" ? "" : spec.unit;
  return { ...spec, type: spec.type === "area" ? "area" : "line", unit, labels: grid.map((t) => new Date(t).toISOString().slice(0, 10)), series, market: m };
}
