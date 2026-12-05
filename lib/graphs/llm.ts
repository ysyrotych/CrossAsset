// LLM layer. Haiku 5.5 plans and edits (cheap, structured); Sonnet 5.5 writes the words and diagram logic.
// Every call uses structured outputs, so there is no JSON-repair code anywhere.

import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { catalogLine, lookup, retrieve } from "./catalog";
import { searchSeries } from "./data";
import { eventCatalogText } from "./events";
import type { BuiltChart, ChartConfig, Commentary, CustomDataset, FlowKind, FlowSpec, SeriesDef } from "./types";

export const PLANNER_MODEL = "claude-haiku-5-5";
export const WRITER_MODEL = "claude-sonnet-5-5";
const PRICE: Record<string, [number, number]> = { [PLANNER_MODEL]: [0.1, 0.5], [WRITER_MODEL]: [2, 10] };

export interface Usage { model: string; input: number; output: number; usd: number }

let client: Anthropic | null = null;
const ai = () => (client ??= new Anthropic());

export async function structured<T extends z.ZodType>(model: string, system: string, user: string, schema: T, effort: "low" | "medium" | "high", maxTokens = 8000) {
  const res = await ai().messages.parse({
    model,
    max_tokens: maxTokens,
    system,
    messages: [{ role: "user", content: user }],
    output_config: { effort, format: zodOutputFormat(schema) },
  });
  if (res.stop_reason === "refusal") throw new Error("The model declined this request.");
  if (!res.parsed_output) throw new Error(`No structured output (stop_reason: ${res.stop_reason})`);
  const [pi, po] = PRICE[model] ?? [0, 0];
  const usage: Usage = { model, input: res.usage.input_tokens, output: res.usage.output_tokens,
    usd: (res.usage.input_tokens * pi + res.usage.output_tokens * po) / 1e6 };
  return { data: res.parsed_output as z.infer<T>, usage };
}

// ── Shared chart schema (what the planner and refiner emit) ───────────────────

const SeriesZ = z.object({
  ref: z.string().describe('"Yahoo:<ticker>", "FRED:<id>", "Custom:<dataset name>", or "search:<plain-English query>" if nothing in the list fits'),
  label: z.string().describe("Short legend label, e.g. 'S&P 500' or 'UST 10Y (rhs)'"),
  axis: z.enum(["left", "right"]),
  render: z.enum(["line", "bar", "area"]),
  hidden: z.boolean().describe("true if fetched only to build a derived ratio/spread and not drawn itself"),
  invert: z.boolean().describe("true to plot on an inverted right axis, the sell-side convention when the driver moves opposite to the asset (e.g. real yields vs gold, USD vs EM)"),
  shift: z.number().int().describe("Months to push this series forward in time (e.g. 6 = a leading indicator advanced 6 months so it lines up with what it predicts); 0 normally"),
});
const DerivedZ = z.object({
  label: z.string(),
  op: z.enum(["ratio", "spread", "corr"]).describe("ratio = a/b relative performance; spread = a−b; corr = rolling correlation of returns/changes"),
  window: z.number().int().describe("Rolling window in months for corr (e.g. 12); 0 otherwise"),
  a: z.number().int().describe("0-based index into series[]"),
  b: z.number().int().describe("0-based index into series[]"),
  axis: z.enum(["left", "right"]),
});
const ChartZ = z.object({
  title: z.string().describe("Working title stating the message, not the data (e.g. 'US equities have left Europe behind')"),
  chartType: z.enum(["line", "area", "bar", "combo", "scatter", "snapshot", "analog", "seasonal"]).describe("analog = event study: one series, paths aligned on event dates; seasonal = this year vs history by calendar day, one series"),
  series: z.array(SeriesZ),
  derived: z.array(DerivedZ),
  range: z.enum(["6M", "1Y", "2Y", "3Y", "5Y", "10Y", "20Y", "MAX"]),
  start: z.string().describe("Custom start date YYYY-MM-DD when a specific year/date/event is named (e.g. 'since 2020' → 2020-01-01, 'since ChatGPT' → 2022-11-30); otherwise empty string"),
  transform: z.enum(["level", "rebase100", "pct_from_start", "yoy", "drawdown", "zscore"]),
  currency: z.enum(["native", "USD"]),
  snapshotMetric: z.enum(["total_return", "cagr", "volatility", "max_drawdown", "latest"]),
  recessions: z.boolean(),
  bands: z.boolean().describe("Draw historical average and ±1σ/±2σ lines (valuation-style 'is this extreme?' charts)"),
  events: z.array(z.object({ date: z.string().describe("YYYY-MM-DD"), label: z.string().describe("≤ 3 words, e.g. 'Sep 2024'") })).describe("analog only: 3–8 event dates from the EVENT LIBRARY or well-known dates; [] otherwise"),
  eventWindow: z.number().int().describe("analog only: months after each event to show (3–36); 0 otherwise"),
  axis: z.string().describe('Value-axis limits in the axis units (percent as plain numbers: -30 means −30%): "min,max" for the left/bar axis, optionally "; min,max" for the right axis; "auto" for either bound, e.g. "-30,auto" or "auto,auto; 0,6". Use "auto,auto" unless the analyst asks to extend, fix, zoom or start the scale somewhere; otherwise keep the current value.'),
});
type ChartOut = z.infer<typeof ChartZ>;

const CRAFT = `How top sell-side desks (Goldman Sachs, J.P. Morgan, BofA, Evercore ISI) build exhibits:
- Cross-market or cross-asset performance: rebase to 100 at a common start, convert to a common currency (USD) so the comparison is honest, and often add a relative-performance ratio (A/B) — a rising line means A is outperforming.
- Relationship between a market and a macro driver: dual axis, the driver on the right axis labelled "(rhs)", same date range; set invert=true on the driver when the relationship is inverse so the lines move together. Rates/spreads are never rebased.
- Cycles and regimes: long range (10Y–20Y+) with NBER recession shading.
- Dispersion or league tables (e.g. which markets/sectors won): "snapshot" horizontal bars of total_return, cagr, volatility or max_drawdown.
- Drawdown views show pain and recovery; YoY suits macro data (CPI, payrolls, GDP).
- Scatter for "does X explain Y" (first series = x, second = y), with enough history (5Y+).
- Event study ("analog"): "what happens after the first Fed cut / after bear-market lows / after elections" — ONE series, 4–8 dated events, eventWindow 6–24 months. The current cycle is drawn bold against history.
- Seasonality ("seasonal"): "is this a normal year / typical path into year-end" — ONE series; range 10Y or 20Y sets the years of history.
- Leading indicators: shift the leading series forward (shift = months, e.g. ISM/copper/curve vs earnings or growth) so the lines overlap; label it e.g. "Curve (adv. 12m, rhs)".
- Rolling correlation (derived op corr, window 12) for "has the stock–bond/asset–driver relationship flipped?".
- Z-score transform or bands=true for "is this stretched vs history?" (valuation, spreads, positioning-style questions).
- Data limits: FRED ICE BofA spread series (BAML*) only have ~3 years of history — for longer credit stories use HYG/LQD or pick a 3Y range. Non-US government yields on FRED are monthly.
- Never more than 4 drawn series on time-series charts; "snapshot" league tables should rank 6–8 markets/assets.
- Dates: "this year"/"YTD" → start = Jan 1 of the current year; "since X" → start at that date; otherwise use range. Each series comes from exactly one source. Prefer index levels for markets, ETFs only when USD tradable terms matter.`;

// ── Planner ───────────────────────────────────────────────────────────────────

const ComputeZ = z.object({
  needed: z.boolean().describe("true when the idea needs custom statistics beyond the chart spec (see QUANT ENGINE)"),
  title: z.string().describe("Message-first working title for the computed exhibit; empty if not needed"),
  task: z.string().describe("Precise spec for a quant: inputs, return definitions, conditioning rule, buckets/thresholds, windows, statistics, CI method, what to plot (bars/lines/scatter/table) and on which axes. Empty if not needed."),
  refs: z.array(z.string()).describe("Series needed, as Yahoo:/FRED:/Custom: refs from the list or search:<ticker or name>"),
  start: z.string().describe("YYYY-MM-DD sample start (long samples for regime work, e.g. 1990-01-01); empty for ~20 years"),
});
const PlanZ = z.object({
  thesis: z.string().describe("One sentence restating the user's idea as a testable claim"),
  analysis: ComputeZ.describe("A computed exhibit, offered as the FIRST proposal when the idea asks for statistics charts alone cannot show"),
  proposals: z.array(z.object({ angle: z.string().describe("One sentence: what this view proves and why a PM would care"), chart: ChartZ })),
});

export const QUANT_RULE = `QUANT ENGINE — you are never limited to the chart spec. When the question needs statistics the spec cannot express, request a computation: regime/bucketed statistics (e.g. correlation by yield level), conditioning on another variable, bootstrap or confidence intervals, sample counts, rolling windows in days (e.g. 90-day correlation of daily returns), betas/regressions/R², hedge ratios, distributions/histograms/percentiles, hit rates, forward returns after a signal or threshold, drawdown/recovery tables, cross-asset correlation matrices, volatility regimes, custom event windows. A Python sandbox will run it on the real daily data and the numbers come from code. Never refuse for lack of a chart type and never fake it with duplicated series.`;

export async function plan(idea: string, custom: CustomDataset[], customOnly: boolean) {
  const candidates = customOnly ? [] : retrieve(idea, 45);
  const list = candidates.map(catalogLine).join("\n");
  const customList = custom.map((d) => `Custom:${d.name} | user upload | ${d.points.length} points`).join("\n");
  const system = `You are the head of a sell-side research charting desk. You turn an analyst's idea into 3–4 distinct, publication-grade chart proposals backed by real data.
${CRAFT}
${QUANT_RULE}
If the idea needs it, fill "analysis" (it becomes the first proposal); still give 2–3 ordinary chart proposals as context views.
Rules:
- Use ONLY refs from the AVAILABLE SERIES list${customOnly ? " (custom uploads only — do not use any other source)" : ', or "search:<query>" when the idea needs something not listed (single stocks: just the ticker, e.g. "search:NVDA")'}.
- Proposals must be genuinely different angles (e.g. headline comparison, relative ratio, risk/drawdown, macro driver, league table).
- Choose a range that fits the question (default 10Y for structural stories, 1Y–3Y for recent moves).
- When the idea is about "what happens after X", include an event-study (analog) proposal; when it asks if a level is "extreme/cheap/stretched", include a z-score or bands view; when one series plausibly leads another, include a shifted lead/lag view.
EVENT LIBRARY (use these exact dates for event studies):
${eventCatalogText()}`;
  const user = `TODAY: ${new Date().toISOString().slice(0, 10)}\nIDEA: ${idea}\n\nAVAILABLE SERIES (source:code | name | region | unit | freq):\n${customList}${customList && list ? "\n" : ""}${list || "(none)"}`;
  const { data, usage } = await structured(PLANNER_MODEL, system, user, PlanZ, "medium");
  return { thesis: data.thesis, proposals: data.proposals, analysis: data.analysis, usage };
}

// ── Turn model output into a ChartConfig (resolving search: refs) ─────────────

export async function toConfig(out: ChartOut, custom: CustomDataset[]): Promise<{ config: ChartConfig; warnings: string[] }> {
  const warnings: string[] = [];
  const series: SeriesDef[] = [];
  for (const [i, s] of out.series.slice(0, 8).entries()) {
    const id = `s${i + 1}`;
    const [prefix, ...rest] = s.ref.split(":");
    const code = rest.join(":").trim();
    if (code.toUpperCase() === "USREC") { out.recessions = true; continue; } // shading, not a line
    if (prefix === "search") {
      // The verified catalog wins over a live search (live results can be dated futures or foreign lines).
      const local = retrieve(code, 1, true)[0];
      if (local && local.label.toLowerCase().split(/[\s()]+/).some((w) => w.length > 2 && code.toLowerCase().split(/\s+/).includes(w))) {
        series.push({ id, source: local.source, code: local.code, label: s.label || local.label, axis: s.axis, render: s.render, hidden: s.hidden, invert: s.invert, shift: s.shift ? Math.max(-24, Math.min(24, s.shift)) : undefined });
        continue;
      }
      const hits = await searchSeries(code);
      const hit = hits.find((h) => h.source === "Yahoo") ?? hits[0];   // searchSeries already ranks the obvious instrument first
      if (!hit) { warnings.push(`No data found for "${code}".`); continue; }
      warnings.push(`"${code}" matched to ${hit.label} (${hit.code}).`);
      series.push({ id, source: hit.source, code: hit.code, label: s.label || hit.label, axis: s.axis, render: s.render, hidden: s.hidden, invert: s.invert, shift: s.shift ? Math.max(-24, Math.min(24, s.shift)) : undefined });
    } else if (prefix === "Custom") {
      if (!custom.some((d) => d.name === code)) { warnings.push(`Custom dataset "${code}" not found.`); continue; }
      series.push({ id, source: "Custom", code, label: s.label, axis: s.axis, render: s.render, hidden: s.hidden, invert: s.invert, shift: s.shift ? Math.max(-24, Math.min(24, s.shift)) : undefined });
    } else {
      const source = prefix === "FRED" ? "FRED" : "Yahoo";
      series.push({ id, source, code, label: s.label || lookup(code)?.label || code, axis: s.axis, render: s.render, hidden: s.hidden, invert: s.invert, shift: s.shift ? Math.max(-24, Math.min(24, s.shift)) : undefined });
    }
  }
  // Derived refs are indexes into the model's series list; ids are `s${index+1}`, so resolve by id.
  const idAt = (k: number) => series.find((x) => x.id === `s${k + 1}`)?.id;
  const derived = out.derived
    .filter((d) => idAt(d.a) && idAt(d.b) && d.a !== d.b)
    .map((d, i) => ({ id: `d${i + 1}`, label: d.label, op: d.op, window: d.op === "corr" ? Math.min(60, Math.max(3, d.window || 12)) : undefined, a: idAt(d.a)!, b: idAt(d.b)!, axis: d.axis }));
  return {
    config: {
      title: out.title, chartType: out.chartType, series, derived, range: out.range, start: /^\d{4}-\d{2}-\d{2}$/.test(out.start) ? out.start : undefined, transform: out.transform,
      currency: out.currency, snapshotMetric: out.snapshotMetric,
      options: { recessions: out.recessions, endLabels: out.chartType !== "analog" && out.chartType !== "seasonal", logScale: false, legend: "top", gridlines: true, bands: out.bands },
      annotations: [],
      events: out.chartType === "analog" ? out.events.filter((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.date)).slice(0, 10) : undefined,
      eventWindow: out.chartType === "analog" ? Math.min(60, Math.max(1, out.eventWindow || 12)) : undefined,
    },
    warnings,
  };
}

export function fromConfig(c: ChartConfig): ChartOut {
  const idx = new Map(c.series.map((s, i) => [s.id, i]));
  return {
    title: c.title, chartType: c.chartType === "custom" ? "line" : c.chartType, range: c.range, start: c.start ?? "", transform: c.transform, currency: c.currency,
    snapshotMetric: c.snapshotMetric ?? "total_return", recessions: c.options.recessions,
    series: c.series.map((s) => ({ ref: `${s.source}:${s.code}`, label: s.label, axis: s.axis, render: s.render ?? "line", hidden: !!s.hidden, invert: !!s.invert, shift: s.shift ?? 0 })),
    derived: c.derived.map((d) => ({ label: d.label, op: d.op, window: d.window ?? 0, a: idx.get(d.a) ?? 0, b: idx.get(d.b) ?? 0, axis: d.axis })),
    bands: !!c.options.bands, events: c.events ?? [], eventWindow: c.eventWindow ?? 0,
    axis: `${c.options.axisMin ?? "auto"},${c.options.axisMax ?? "auto"}; ${c.options.axisMinR ?? "auto"},${c.options.axisMaxR ?? "auto"}`,
  };
}

// ── Analyst: headline + fact-cited commentary ────────────────────────────────

const CommentaryZ = z.object({
  headline: z.string().describe("Exhibit headline that states the takeaway in ≤ 12 words, sell-side style, sentence case (only first word and proper nouns capitalised). No numbers that are not in the facts."),
  bullets: z.array(z.object({
    text: z.string().describe("One sharp sentence a PM would underline. Use exact numbers from the facts."),
    facts: z.array(z.string()).describe("IDs of the facts this sentence relies on, e.g. ['F1','F3']"),
  })),
  annotations: z.array(z.object({ date: z.string().describe("YYYY-MM-DD, must be inside the chart window"), label: z.string().describe("≤ 4 words") })),
  followUps: z.array(z.string()).describe("3 short follow-up edits (≤ 8 words) that this tool can actually do with market/FRED series: add or swap a market, change window, show ratio or drawdown, add a macro driver on the right axis, switch to USD, rank as bars. Also possible: rolling correlation, z-score vs history, ±σ bands, shift a leading series forward N months, event study after dated events, seasonality vs history. Ratios only between two prices/indices, never price vs a yield. Never fundamentals, sector weights or earnings."),
});

export async function analyse(built: BuiltChart, idea: string) {
  const inv = new Set(built.config.series.filter((d) => d.invert).map((d) => d.id));
  const series = built.series.filter((s) => s.points.length).map((s) => `${s.label} [${s.unit}${s.currency ? `, ${s.currency}` : ""}${s.derived ? ", derived" : ""}${inv.has(s.id) ? ", drawn on an inverted axis for display only — the values and facts are the actual series, never call the series itself 'inverted'" : ""}]`).join("; ");
  const system = `You are a senior sell-side strategist writing the headline and commentary under one exhibit.
Rules: cite only the numbered FACTS; every bullet must list the fact IDs it uses; never invent a number, date or cause you cannot support from the facts. Copy every number exactly as written in a fact — never compute new ones yourself (no differences, gaps, ratios or sums); to contrast two values, quote both (you may name well-known events, e.g. "the 2022 rate shock", only as context for a dated move in the facts). 2–3 bullets. Annotations: at most 2, only for meaningful turning points that appear in the facts (a peak, trough or regime break inside the window) — never the start or end of the chart. Tone: confident, specific, no hedging filler.`;
  const user = `ANALYST'S IDEA: ${idea}\nCHART: ${built.config.chartType}; ${built.subtitle}\nSERIES: ${series}\nFACTS:\n${built.facts.map((f) => `${f.id}: ${f.text}`).join("\n")}`;
  const { data, usage } = await structured(WRITER_MODEL, system, user, CommentaryZ, "medium", 4000);

  const ids = new Set(built.facts.map((f) => f.id));
  const ts = built.rows.map((r) => r.t as number);
  const lo = ts[0] ?? 0, hi = ts.at(-1) ?? 0;
  const annotations = data.annotations.flatMap((a) => {
    const t = Date.parse(`${a.date}T00:00:00Z`);
    const edge = (hi - lo) * 0.04;
    if (!isFinite(t) || t < lo + edge || t > hi - edge) return [];
    const near = ts.reduce((best, x) => (Math.abs(x - t) < Math.abs(best - t) ? x : best), lo);
    return [{ date: new Date(near).toISOString().slice(0, 10), label: a.label.slice(0, 32) }];
  }).slice(0, 2);
  const commentary: Commentary = {
    headline: data.headline,
    bullets: verifiedOnly(data.bullets.map((b) => ({ text: b.text, facts: b.facts.filter((f) => ids.has(f)) })).filter((b) => b.facts.length), built.facts.map((f) => f.text).join(" ")).slice(0, 3),
    followUps: data.followUps.slice(0, 3),
    model: WRITER_MODEL,
  };
  return { commentary, annotations, usage };
}

// ── Chart copilot: chat message → answer and/or edit, with full context ─────

const RefineZ = z.object({
  intent: z.enum(["edit", "answer", "both", "compute"]).describe("edit = change the chart; answer = a question about the chart/data, leave the chart unchanged; both = answer and also change it; compute = run the quant engine and replace the exhibit with the computed result"),
  compute: ComputeZ.pick({ task: true, refs: true, start: true }).describe("For intent=compute: the computation. Otherwise empty task, [] refs, empty start."),
  reply: z.string().describe("≤ 25 words. For edits, say what changed concretely (e.g. 'Added Nikkei 225 in USD; window now starts Jan 2020.'). For answers, a one-line lead-in."),
  answer: z.string().describe("For answer/both: 2–4 sentences an analyst can paste, using only numbers from FACTS and citing them inline like [F3]. Say plainly when the data shown cannot answer it and suggest the chart that would. Empty string for pure edits."),
  chart: ChartZ.describe("The full chart spec after the edit. For intent=answer return the CURRENT CHART unchanged."),
  headline: z.string().describe("New exhibit headline if the user asked to retitle or the message changes the story, sentence case; otherwise empty string"),
  annotations: z.object({
    mode: z.enum(["keep", "replace", "clear"]),
    items: z.array(z.object({ date: z.string().describe("YYYY-MM-DD inside the window"), label: z.string().describe("≤ 4 words") })),
  }).describe("Callouts on the chart. 'replace' when the user asks to mark/label/annotate events; 'clear' to remove them; otherwise 'keep'"),
  suggestions: z.array(z.string()).describe("2–3 next steps (≤ 8 words) this tool can do, tailored to the conversation so far"),
});

export interface ChatTurn { role: "user" | "ai"; text: string }
export interface RefineContext {
  idea: string;
  headline: string;
  commentary: Commentary | null;
  history: ChatTurn[];
  current: BuiltChart;     // rebuilt server-side from the config, so facts are authoritative
}

function parseAxis(s: string) {
  const num = (x?: string) => { const v = parseFloat((x ?? "").replace(/[%−]/g, (m) => (m === "−" ? "-" : ""))); return isFinite(v) ? v : null; };
  const [l = "", r = ""] = (s || "").split(";");
  const [lo, hi] = l.split(","), [rlo, rhi] = r.split(",");
  return { min: num(lo), max: num(hi), rightMin: num(rlo), rightMax: num(rhi) };
}

// Every number in commentary must appear in a computed fact. Bullets that state an unbacked number are dropped
// (as long as at least one verified bullet remains), so nothing on the exhibit is unverifiable.
const NUM = /[−-]?\d+(?:\.\d+)?/g;
function verifiedOnly<T extends { text: string }>(bullets: T[], factText: string): T[] {
  const have = new Set((factText.replace(/,(?=\d{3})/g, "").match(NUM) ?? []).flatMap((n) => { const v = Math.abs(+n.replace("−", "-")); return [String(v), v.toFixed(1), v.toFixed(0), v.toFixed(2)]; }));
  const ok = (t: string) => (t.replace(/,(?=\d{3})/g, "").replace(/\b(S&P|FTSE|Nasdaq|Russell|STOXX|Nikkei|DAX|CAC|MSCI)\s*\d+/gi, "").match(NUM) ?? []).every((n) => {
    const v = Math.abs(+n.replace("−", "-"));
    return (Number.isInteger(v) && (v <= 12 || (v >= 1900 && v <= 2100))) || have.has(String(v)) || have.has(v.toFixed(1)) || have.has(v.toFixed(2));
  });
  const good = bullets.filter((b) => ok(b.text));
  return good.length ? good : bullets;
}

export async function refine(config: ChartConfig, message: string, custom: CustomDataset[], ctx: RefineContext) {
  const cands = retrieve(`${message} ${ctx.idea} ${config.series.map((s) => s.label).join(" ")}`, 36);
  const b = ctx.current;
  const statsLine = b.stats.map((x) => `${x.label}: ${x.firstDate}→${x.lastDate}, chg ${x.change.toFixed(1)}${x.cagr != null ? `, CAGR ${x.cagr.toFixed(1)}%` : ""}${x.vol != null ? `, vol ${x.vol.toFixed(1)}%` : ""}${x.maxDrawdown != null ? `, MDD ${x.maxDrawdown.toFixed(1)}%` : ""}, high ${num(x.high)} (${x.highDate}), low ${num(x.low)} (${x.lowDate})`).join("\n");
  const system = `You are the analyst's charting copilot on a sell-side research desk. The analyst is looking at one exhibit and talking to you about it.
You can (a) answer questions about what the chart shows, grounded only in the FACTS and STATS below, and/or (b) edit the chart spec. Decide which from the message: questions ("why…", "what does…", "is…", "how much…") are answers; instructions are edits; "show me whether…" is usually both.
Resolve references using the CONVERSATION ("it", "that one", "the second series", "undo the yen", "go back to 10 years"). Keep every part of the spec the user did not ask to change — series order, labels, axes, colours-by-order, transform, window.
${CRAFT}
${QUANT_RULE}
${b.analysis ? `THE CURRENT EXHIBIT IS A COMPUTED ANALYSIS. Task: ${b.analysis.task}\nRefs: ${b.analysis.refs.join(", ")}; start ${b.analysis.start || "default"}. Follow-up edits to it (other buckets, windows, CI level, more series, different plot) are intent=compute with an updated full task; switching back to a plain market chart is intent=edit.` : ""}
Editing rules:
- Use ONLY refs already in the chart, refs from the AVAILABLE SERIES list, Custom:<name> for uploads, or "search:<query>" for anything else. For single stocks write just the ticker, e.g. "search:NBIS", "search:CRWV", "search:META"; for indices the index name, e.g. "search:Hang Seng index".
- "Never more than 4 series" is a style default, not a hard limit: if the analyst explicitly asks to add a fifth, add it (up to 6) and mention it may be busy — never silently drop something they did not ask to remove.
- Adding a non-US market to a USD comparison: keep currency USD. Mixing a price with a yield: put the yield on the right axis, never rebase it.
- Axis scale requests ("extend the axis to −30%", "start the y-axis at 0", "cap it at 50", "zoom in") are edits: set chart.axis min/max in the axis's displayed units and leave everything else unchanged. "Reset/auto axis" = null.
- If a request cannot be done with market/FRED data (e.g. earnings estimates, fund flows, positioning), say so in reply and propose the closest proxy that exists; do not invent tickers.
EVENT LIBRARY for event studies (use these exact dates when relevant):
${eventCatalogText()}`;
  const user = `TODAY: ${new Date().toISOString().slice(0, 10)}
ORIGINAL IDEA: ${ctx.idea || "(none)"}
EXHIBIT HEADLINE: ${ctx.headline || config.title}
SUBTITLE: ${b.subtitle}
CURRENT CHART SPEC:
${JSON.stringify(fromConfig(config))}
ANNOTATIONS ON CHART: ${config.annotations.length ? config.annotations.map((x) => `${x.date} "${x.label}"`).join("; ") : "none"}
CURRENT TAKEAWAYS: ${ctx.commentary?.bullets.map((x) => x.text).join(" | ") || "none"}
FACTS (computed from the live data shown):
${b.facts.map((f) => `${f.id}: ${f.text}`).join("\n") || "none"}
STATS:
${statsLine || "none"}
DATA WARNINGS: ${b.warnings.join(" ") || "none"}
CONVERSATION SO FAR:
${ctx.history.slice(-10).map((t) => `${t.role === "user" ? "Analyst" : "You"}: ${t.text}`).join("\n") || "(first message)"}

ANALYST NOW SAYS: ${message}

AVAILABLE SERIES:
${cands.map(catalogLine).join("\n")}${custom.length ? `\n${custom.map((d) => `Custom:${d.name}`).join("\n")}` : ""}`;
  const { data, usage } = await structured(WRITER_MODEL, system, user, RefineZ, "low", 6000);
  const intent = data.intent;
  let next = config, warnings: string[] = [];
  if (intent === "edit" || intent === "both") {
    const r = await toConfig(data.chart, custom);
    next = r.config; warnings = r.warnings;
    const ax = parseAxis(data.chart.axis);
    next.options = { ...config.options, recessions: data.chart.recessions, bands: data.chart.bands,
      endLabels: next.chartType === "analog" || next.chartType === "seasonal" ? false : config.options.endLabels,
      axisMin: ax?.min ?? null, axisMax: ax?.max ?? null, axisMinR: ax?.rightMin ?? null, axisMaxR: ax?.rightMax ?? null };
  }
  return { config: next, intent, compute: data.compute, reply: data.reply, answer: data.answer.trim(), headline: data.headline.trim(), annotations: data.annotations,
    suggestions: data.suggestions.slice(0, 3), warnings, usage };
}

const num = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2));

// Human-readable list of what an edit changed (shown as chips under the copilot's reply).
export function describeChange(a: ChartConfig, b: ChartConfig): string[] {
  const out: string[] = [];
  const key = (s: SeriesDef) => `${s.source}:${s.code}`;
  const ak = new Set(a.series.filter((s) => !s.hidden).map(key)), bk = new Set(b.series.filter((s) => !s.hidden).map(key));
  for (const s of b.series) if (!s.hidden && !ak.has(key(s))) out.push(`+ ${s.label}`);
  for (const s of a.series) if (!s.hidden && !bk.has(key(s))) out.push(`− ${s.label}`);
  for (const d of b.derived) if (!a.derived.some((x) => x.label === d.label)) out.push(`+ ${d.label}`);
  for (const d of a.derived) if (!b.derived.some((x) => x.label === d.label)) out.push(`− ${d.label}`);
  if (a.chartType !== b.chartType) out.push(`Type: ${b.chartType}`);
  if (a.transform !== b.transform) out.push(`View: ${b.transform}`);
  if (a.range !== b.range || a.start !== b.start) out.push(b.start ? `Since ${b.start.slice(0, 7)}` : `Window: ${b.range}`);
  if (a.currency !== b.currency) out.push(b.currency === "USD" ? "In USD" : "Local currency");
  for (const s of b.series) {
    const o = a.series.find((x) => key(x) === key(s));
    if (o && o.axis !== s.axis) out.push(`${s.label} → ${s.axis} axis`);
    if (o && !!o.invert !== !!s.invert) out.push(`${s.label} ${s.invert ? "inverted" : "upright"}`);
    if (o && (o.shift ?? 0) !== (s.shift ?? 0)) out.push(`${s.label} shifted ${s.shift ?? 0}m`);
  }
  if (!!a.options.recessions !== !!b.options.recessions) out.push(b.options.recessions ? "Recession shading" : "No shading");
  if (!!a.options.bands !== !!b.options.bands) out.push(b.options.bands ? "±σ bands" : "No bands");
  const axTxt = (lo?: number | null, hi?: number | null) => (lo == null && hi == null ? "auto" : `${lo ?? "auto"} to ${hi ?? "auto"}`);
  if ((a.options.axisMin ?? null) !== (b.options.axisMin ?? null) || (a.options.axisMax ?? null) !== (b.options.axisMax ?? null)) out.push(`Axis: ${axTxt(b.options.axisMin, b.options.axisMax)}`);
  if ((a.options.axisMinR ?? null) !== (b.options.axisMinR ?? null) || (a.options.axisMaxR ?? null) !== (b.options.axisMaxR ?? null)) out.push(`Right axis: ${axTxt(b.options.axisMinR, b.options.axisMaxR)}`);
  return out.slice(0, 6);
}

// ── Flow / logic maps ─────────────────────────────────────────────────────────

const FlowZ = z.object({
  title: z.string().describe("Sell-side exhibit headline stating the insight, sentence case, ≤ 12 words (e.g. 'Concentrate economics let PepsiCo keep the margin while bottlers carry the capex')"),
  subtitle: z.string().describe("Plain description of what is mapped, ≤ 10 words, e.g. 'Simplified flow of goods and cash, FY2025'"),
  orientation: z.enum(["LR", "TB"]),
  nodes: z.array(z.object({
    id: z.string(), label: z.string().describe("≤ 3 words, a proper noun or role (e.g. 'Bottlers', 'Frito-Lay')"), sub: z.string().describe("≤ 6 words: a hard fact such as a number or share from the source (e.g. '~60% of revenue'); empty if none known"),
    kind: z.enum(["core", "actor", "asset", "metric", "risk", "decision"]),
    lane: z.string().describe("Group name, one word or two: e.g. 'Suppliers', 'Company', 'Customers', 'Capital', 'Operations'. 3–5 groups total."),
  })),
  edges: z.array(z.object({
    from: z.string(), to: z.string(), label: z.string().describe("≤ 6 words, read in a numbered key below the diagram, e.g. 'Pays for concentrate' or 'Ships finished drinks'"),
    kind: z.enum(["flow", "money", "risk", "control"]),
  })),
  groups: z.array(z.object({ name: z.string(), items: z.array(z.object({ label: z.string(), sub: z.string() })) })),
  bridge: z.array(z.object({ label: z.string(), value: z.number(), kind: z.enum(["start", "delta", "subtotal", "end"]) })),
  unit: z.string().describe("Unit for bridge values, e.g. '$bn'; empty otherwise"),
  takeaway: z.string().describe("One sentence: the 'so what' a PM should remember"),
  source: z.string().describe("Where the information came from, e.g. 'Company filings; user document'"),
});

const FLOW_GUIDE: Record<FlowKind, string> = {
  business_model: "Business model map: how value and cash move between the company, its suppliers, financiers and customers. 6–12 nodes, money edges for cash, lanes for stakeholder groups. Use groups=[], bridge=[].",
  value_chain: "Value/supply chain left-to-right from raw inputs to end demand, lanes = stages, mark chokepoints as 'risk' nodes. groups=[], bridge=[].",
  decision_tree: "Top-down decision or scenario tree (orientation TB): 'decision' nodes for questions, edge labels for branches (Yes/No, Bull/Base/Bear), leaves as 'metric' nodes with outcomes. groups=[], bridge=[].",
  market_map: "Market map like a sell-side TAM/landscape exhibit: 3–6 groups (segments), each with 2–8 companies/products and a short sub (share, revenue, role). nodes=[], edges=[], bridge=[].",
  process: "Process / transmission mechanism, e.g. how a Fed hike passes through to assets: ordered steps, risk nodes where it can break. groups=[], bridge=[].",
  bridge: "Financial bridge (waterfall) like a sell-side P&L or valuation build: start value, signed deltas, optional subtotals, end value; numbers must be consistent (start + deltas = subtotal/end). nodes=[], edges=[], groups=[].",
};

export async function flow(kind: FlowKind, description: string, document: string) {
  const system = `You design logic diagrams for an institutional research publication (think a Goldman Sachs or Morgan Stanley initiation primer). You extract the real structure of the business or argument — not generic boxes.
Restraint is the style: 7–10 nodes, at most 12 edges, one core node. Order the edges in the sequence a reader should follow (e.g. the cash cycle from customer to company to capital providers) because they are numbered 1, 2, 3 in a key. Do not draw both directions of every relationship — only flows that matter for the insight. Avoid metric-only boxes like 'Free cash flow' unless the insight is about it. Use specific names and numbers from the description or document; never invent figures (leave sub empty instead). Node ids must be unique short slugs and every edge must reference existing ids.
Diagram type: ${FLOW_GUIDE[kind]}`;
  const user = `REQUEST: ${description || "Build the most insightful diagram from the document."}${document ? `\n\nDOCUMENT:\n${document}` : ""}`;
  const { data, usage } = await structured(WRITER_MODEL, system, user, FlowZ, "medium", 8000);
  const ids = new Set(data.nodes.map((n) => n.id));
  const spec: FlowSpec = {
    kind, title: data.title, subtitle: data.subtitle,
    orientation: kind === "decision_tree" ? "TB" : data.orientation,
    nodes: data.nodes.map((n) => ({ ...n, sub: n.sub || undefined })),
    edges: data.edges.filter((e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to).map((e) => ({ ...e, label: e.label || undefined })),
    groups: data.groups.map((g) => ({ name: g.name, items: g.items.map((i) => ({ label: i.label, sub: i.sub || undefined })) })),
    bridge: data.bridge, unit: data.unit, takeaway: data.takeaway, source: data.source,
  };
  return { spec, usage };
}
