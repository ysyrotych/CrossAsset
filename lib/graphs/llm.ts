// LLM layer. Haiku 5.5 plans and edits (cheap, structured); Sonnet 5.5 writes the words and diagram logic.
// Every call uses structured outputs, so there is no JSON-repair code anywhere.

import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { catalogLine, lookup, retrieve } from "./catalog";
import { searchSeries } from "./data";
import type { BuiltChart, ChartConfig, Commentary, CustomDataset, FlowKind, FlowSpec, SeriesDef } from "./types";

export const PLANNER_MODEL = "claude-haiku-5-5";
export const WRITER_MODEL = "claude-sonnet-5-5";
const PRICE: Record<string, [number, number]> = { [PLANNER_MODEL]: [0.1, 0.5], [WRITER_MODEL]: [2, 10] };

export interface Usage { model: string; input: number; output: number; usd: number }

let client: Anthropic | null = null;
const ai = () => (client ??= new Anthropic());

async function structured<T extends z.ZodType>(model: string, system: string, user: string, schema: T, effort: "low" | "medium" | "high", maxTokens = 8000) {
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
});
const DerivedZ = z.object({
  label: z.string(),
  op: z.enum(["ratio", "spread"]),
  a: z.number().int().describe("0-based index into series[]"),
  b: z.number().int().describe("0-based index into series[]"),
  axis: z.enum(["left", "right"]),
});
const ChartZ = z.object({
  title: z.string().describe("Working title stating the message, not the data (e.g. 'US equities have left Europe behind')"),
  chartType: z.enum(["line", "area", "bar", "combo", "scatter", "snapshot"]),
  series: z.array(SeriesZ),
  derived: z.array(DerivedZ),
  range: z.enum(["6M", "1Y", "2Y", "3Y", "5Y", "10Y", "20Y", "MAX"]),
  start: z.string().describe("Custom start date YYYY-MM-DD when a specific year/date/event is named (e.g. 'since 2020' → 2020-01-01, 'since ChatGPT' → 2022-11-30); otherwise empty string"),
  transform: z.enum(["level", "rebase100", "pct_from_start", "yoy", "drawdown"]),
  currency: z.enum(["native", "USD"]),
  snapshotMetric: z.enum(["total_return", "cagr", "volatility", "max_drawdown", "latest"]),
  recessions: z.boolean(),
});
type ChartOut = z.infer<typeof ChartZ>;

const CRAFT = `How top sell-side desks (Goldman Sachs, J.P. Morgan, BofA, Evercore ISI) build exhibits:
- Cross-market or cross-asset performance: rebase to 100 at a common start, convert to a common currency (USD) so the comparison is honest, and often add a relative-performance ratio (A/B) — a rising line means A is outperforming.
- Relationship between a market and a macro driver: dual axis, the driver on the right axis labelled "(rhs)", same date range; set invert=true on the driver when the relationship is inverse so the lines move together. Rates/spreads are never rebased.
- Cycles and regimes: long range (10Y–20Y+) with NBER recession shading.
- Dispersion or league tables (e.g. which markets/sectors won): "snapshot" horizontal bars of total_return, cagr, volatility or max_drawdown.
- Drawdown views show pain and recovery; YoY suits macro data (CPI, payrolls, GDP).
- Scatter for "does X explain Y" (first series = x, second = y), with enough history (5Y+).
- Data limits: FRED ICE BofA spread series (BAML*) only have ~3 years of history — for longer credit stories use HYG/LQD or pick a 3Y range. Non-US government yields on FRED are monthly.
- Never more than 4 drawn series on time-series charts; "snapshot" league tables should rank 6–8 markets/assets.
- Dates: "this year"/"YTD" → start = Jan 1 of the current year; "since X" → start at that date; otherwise use range. Each series comes from exactly one source. Prefer index levels for markets, ETFs only when USD tradable terms matter.`;

// ── Planner ───────────────────────────────────────────────────────────────────

const PlanZ = z.object({
  thesis: z.string().describe("One sentence restating the user's idea as a testable claim"),
  proposals: z.array(z.object({ angle: z.string().describe("One sentence: what this view proves and why a PM would care"), chart: ChartZ })),
});

export async function plan(idea: string, custom: CustomDataset[], customOnly: boolean) {
  const candidates = customOnly ? [] : retrieve(idea, 45);
  const list = candidates.map(catalogLine).join("\n");
  const customList = custom.map((d) => `Custom:${d.name} | user upload | ${d.points.length} points`).join("\n");
  const system = `You are the head of a sell-side research charting desk. You turn an analyst's idea into 3–4 distinct, publication-grade chart proposals backed by real data.
${CRAFT}
Rules:
- Use ONLY refs from the AVAILABLE SERIES list${customOnly ? " (custom uploads only — do not use any other source)" : ', or "search:<query>" when the idea needs something not listed'}.
- Proposals must be genuinely different angles (e.g. headline comparison, relative ratio, risk/drawdown, macro driver, league table).
- Choose a range that fits the question (default 10Y for structural stories, 1Y–3Y for recent moves).`;
  const user = `TODAY: ${new Date().toISOString().slice(0, 10)}\nIDEA: ${idea}\n\nAVAILABLE SERIES (source:code | name | region | unit | freq):\n${customList}${customList && list ? "\n" : ""}${list || "(none)"}`;
  const { data, usage } = await structured(PLANNER_MODEL, system, user, PlanZ, "medium");
  return { thesis: data.thesis, proposals: data.proposals, usage };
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
      const hits = await searchSeries(code);
      const hit = hits.find((h) => h.source === "Yahoo" && /INDEX/.test(h.detail)) ?? hits.find((h) => h.source === "Yahoo" && /ETF/.test(h.detail)) ?? hits[0];
      if (!hit) { warnings.push(`No data found for "${code}".`); continue; }
      warnings.push(`"${code}" matched to ${hit.label} (${hit.code}).`);
      series.push({ id, source: hit.source, code: hit.code, label: s.label || hit.label, axis: s.axis, render: s.render, hidden: s.hidden, invert: s.invert });
    } else if (prefix === "Custom") {
      if (!custom.some((d) => d.name === code)) { warnings.push(`Custom dataset "${code}" not found.`); continue; }
      series.push({ id, source: "Custom", code, label: s.label, axis: s.axis, render: s.render, hidden: s.hidden, invert: s.invert });
    } else {
      const source = prefix === "FRED" ? "FRED" : "Yahoo";
      series.push({ id, source, code, label: s.label || lookup(code)?.label || code, axis: s.axis, render: s.render, hidden: s.hidden, invert: s.invert });
    }
  }
  // Derived refs are indexes into the model's series list; ids are `s${index+1}`, so resolve by id.
  const idAt = (k: number) => series.find((x) => x.id === `s${k + 1}`)?.id;
  const derived = out.derived
    .filter((d) => idAt(d.a) && idAt(d.b) && d.a !== d.b)
    .map((d, i) => ({ id: `d${i + 1}`, label: d.label, op: d.op, a: idAt(d.a)!, b: idAt(d.b)!, axis: d.axis }));
  return {
    config: {
      title: out.title, chartType: out.chartType, series, derived, range: out.range, start: /^\d{4}-\d{2}-\d{2}$/.test(out.start) ? out.start : undefined, transform: out.transform,
      currency: out.currency, snapshotMetric: out.snapshotMetric,
      options: { recessions: out.recessions, endLabels: true, logScale: false, legend: "top", gridlines: true },
      annotations: [],
    },
    warnings,
  };
}

export function fromConfig(c: ChartConfig): ChartOut {
  const idx = new Map(c.series.map((s, i) => [s.id, i]));
  return {
    title: c.title, chartType: c.chartType, range: c.range, start: c.start ?? "", transform: c.transform, currency: c.currency,
    snapshotMetric: c.snapshotMetric ?? "total_return", recessions: c.options.recessions,
    series: c.series.map((s) => ({ ref: `${s.source}:${s.code}`, label: s.label, axis: s.axis, render: s.render ?? "line", hidden: !!s.hidden, invert: !!s.invert })),
    derived: c.derived.map((d) => ({ label: d.label, op: d.op, a: idx.get(d.a) ?? 0, b: idx.get(d.b) ?? 0, axis: d.axis })),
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
  followUps: z.array(z.string()).describe("3 short follow-up edits (≤ 8 words) that this tool can actually do with market/FRED series: add or swap a market, change window, show ratio or drawdown, add a macro driver on the right axis, switch to USD, rank as bars. Ratios only between two prices/indices, never price vs a yield. Never fundamentals, sector weights, earnings or rolling windows."),
});

export async function analyse(built: BuiltChart, idea: string) {
  const inv = new Set(built.config.series.filter((d) => d.invert).map((d) => d.id));
  const series = built.series.filter((s) => s.points.length).map((s) => `${s.label} [${s.unit}${s.currency ? `, ${s.currency}` : ""}${s.derived ? ", derived" : ""}${inv.has(s.id) ? ", drawn on an inverted axis for display only — the values and facts are the actual series, never call the series itself 'inverted'" : ""}]`).join("; ");
  const system = `You are a senior sell-side strategist writing the headline and commentary under one exhibit.
Rules: cite only the numbered FACTS; every bullet must list the fact IDs it uses; never invent a number, date or cause you cannot support from the facts (you may name well-known events, e.g. "the 2022 rate shock", only as context for a dated move in the facts). 2–3 bullets. Annotations: at most 2, only for meaningful turning points that appear in the facts (a peak, trough or regime break inside the window) — never the start or end of the chart. Tone: confident, specific, no hedging filler.`;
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
    bullets: data.bullets.map((b) => ({ text: b.text, facts: b.facts.filter((f) => ids.has(f)) })).filter((b) => b.facts.length).slice(0, 3),
    followUps: data.followUps.slice(0, 3),
    model: WRITER_MODEL,
  };
  return { commentary, annotations, usage };
}

// ── Refiner: chat message → new config ───────────────────────────────────────

const RefineZ = z.object({
  reply: z.string().describe("One short plain sentence (≤ 20 words) saying what changed, e.g. 'Added Nikkei 225 and DAX; window now starts Jan 2020.'"),
  chart: ChartZ,
  headline: z.string().describe("New headline if the user asked to retitle, otherwise empty string"),
});

export async function refine(config: ChartConfig, message: string, custom: CustomDataset[]) {
  const cands = retrieve(`${message} ${config.series.map((s) => s.label).join(" ")}`, 30);
  const system = `You edit an existing chart specification for a sell-side analyst. Apply the request precisely and change nothing else.
${CRAFT}
Use ONLY refs already in the chart, refs from the AVAILABLE SERIES list, Custom:<name> for uploads, or "search:<query>" for anything else.`;
  const user = `TODAY: ${new Date().toISOString().slice(0, 10)}\nCURRENT CHART:\n${JSON.stringify(fromConfig(config))}\n\nREQUEST: ${message}\n\nAVAILABLE SERIES:\n${cands.map(catalogLine).join("\n")}${custom.length ? `\n${custom.map((d) => `Custom:${d.name}`).join("\n")}` : ""}`;
  const { data, usage } = await structured(PLANNER_MODEL, system, user, RefineZ, "medium");
  const { config: next, warnings } = await toConfig(data.chart, custom);
  next.options = { ...config.options, recessions: data.chart.recessions };
  return { config: next, reply: data.reply, headline: data.headline.trim(), warnings, usage };
}

// ── Flow / logic maps ─────────────────────────────────────────────────────────

const FlowZ = z.object({
  title: z.string().describe("Headline stating the insight of the diagram"),
  subtitle: z.string(),
  orientation: z.enum(["LR", "TB"]),
  nodes: z.array(z.object({
    id: z.string(), label: z.string().describe("≤ 4 words"), sub: z.string().describe("≤ 7 words of detail, e.g. a key number; empty if none"),
    kind: z.enum(["core", "actor", "asset", "metric", "risk", "decision"]),
    lane: z.string().describe("Swimlane/stage name grouping related nodes, e.g. 'Capital', 'Operations', 'Customers'"),
  })),
  edges: z.array(z.object({
    from: z.string(), to: z.string(), label: z.string().describe("≤ 4 words, empty if obvious"),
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
  const system = `You design logic diagrams for an institutional research publication. You extract the real structure of the business or argument — not generic boxes. Use specific names and numbers from the description or document; never invent figures (leave sub empty instead). Node ids must be unique short slugs and every edge must reference existing ids.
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
