// Quant engine: anything the chart spec cannot express (regime/bucketed statistics, bootstrap CIs, sample counts,
// regressions, rolling windows in days, forward returns after signals, distributions, hit rates…) is computed by
// Claude writing and running Python in Anthropic's sandboxed code-execution container against the real fetched data.
// The numbers on the exhibit are parsed from the program's own stdout (RESULT_JSON=…), never typed by the model.

import Anthropic, { toFile } from "@anthropic-ai/sdk";
import { z } from "zod";
import { lookup, retrieve } from "./catalog";
import { fetchRaw, searchSeries } from "./data";
import { WRITER_MODEL, type Usage } from "./llm";
import type { AnalysisResult, BuiltChart, ChartConfig, CustomDataset, Point, SeriesDef, Source } from "./types";

let client: Anthropic | null = null;
const ai = () => (client ??= new Anthropic());
const PRICE_IN = 2, PRICE_OUT = 10;

export interface AnalysisSpec { task: string; refs: string[]; start: string; title?: string }

const ResultZ = z.object({
  kind: z.enum(["bars", "lines", "scatter", "table"]),
  headline: z.string(),
  subtitle: z.string(),
  unit: z.string().default(""),
  categories: z.array(z.string()).optional(),
  x: z.array(z.union([z.string(), z.number()])).optional(),
  xLabel: z.string().optional(),
  yLabel: z.string().optional(),
  series: z.array(z.object({
    name: z.string(),
    values: z.array(z.number().nullable()),
    lo: z.array(z.number().nullable()).optional(),
    hi: z.array(z.number().nullable()).optional(),
    n: z.array(z.number().nullable()).optional(),
    x: z.array(z.number().nullable()).optional(),
  })).default([]),
  table: z.object({ columns: z.array(z.string()), rows: z.array(z.array(z.union([z.string(), z.number(), z.null()]))) }).optional(),
  refLines: z.array(z.object({ y: z.number(), label: z.string() })).optional(),
  facts: z.array(z.string()).default([]),
  takeaways: z.array(z.string()).default([]),
  method: z.string().default(""),
});

const safeCol = (s: string, used: Set<string>) => {
  let c = s.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 28) || "series";
  while (used.has(c)) c += "_";
  used.add(c); return c;
};

async function resolve(ref: string, custom: CustomDataset[]): Promise<SeriesDef | null> {
  const [prefix, ...rest] = ref.split(":");
  const code = rest.join(":").trim() || ref.trim();
  if (prefix === "FRED" || prefix === "Yahoo") return { id: "", source: prefix as Source, code, label: lookup(code)?.label ?? code, axis: "left" };
  if (prefix === "Custom") return custom.some((d) => d.name === code) ? { id: "", source: "Custom", code, label: code, axis: "left" } : null;
  const local = retrieve(code, 1, true)[0];
  if (local && local.label.toLowerCase().split(/[\s()]+/).some((w) => w.length > 2 && code.toLowerCase().includes(w))) return { id: "", source: local.source, code: local.code, label: local.label, axis: "left" };
  const hit = (await searchSeries(code))[0];
  return hit ? { id: "", source: hit.source, code: hit.code, label: hit.label, axis: "left" } : null;
}

export async function runAnalysis(spec: AnalysisSpec, custom: CustomDataset[], context = ""): Promise<{ built: BuiltChart; usage: Usage; code: string[]; warnings: string[] }> {
  const warnings: string[] = [];
  const start = /^\d{4}-\d{2}-\d{2}$/.test(spec.start) ? Date.parse(`${spec.start}T00:00:00Z`) : Date.UTC(new Date().getUTCFullYear() - 20, 0, 1);
  const defs = (await Promise.all(spec.refs.slice(0, 10).map((r) => resolve(r, custom)))).filter((d): d is SeriesDef => !!d);
  if (!defs.length) throw new Error("None of the series for this analysis could be found.");

  // Daily history where the source has it (FRED and Yahoo daily); custom uploads as given.
  const used = new Set<string>();
  const cols: { col: string; def: SeriesDef; pts: Point[]; unit: string }[] = [];
  await Promise.all(defs.map(async (d) => {
    try {
      const raw = await fetchRaw(d.source, d.code, start, custom, "1d");
      if (raw.points.length < 10) { warnings.push(`${d.label}: too little data.`); return; }
      cols.push({ col: "", def: d, pts: raw.points, unit: lookup(d.code)?.unit ?? (d.source === "FRED" ? "see FRED" : "price") });
    } catch (e) { warnings.push(`${d.label}: ${e instanceof Error ? e.message : e}`); }
  }));
  if (!cols.length) throw new Error(`No data could be fetched. ${warnings.join(" ")}`);
  cols.sort((a, b) => defs.indexOf(a.def) - defs.indexOf(b.def));
  for (const c of cols) c.col = safeCol(c.def.label, used);

  const dates = [...new Set(cols.flatMap((c) => c.pts.map((p) => p.t)))].sort((a, b) => a - b);
  const maps = cols.map((c) => new Map(c.pts.map((p) => [p.t, p.v])));
  const lines = [["date", ...cols.map((c) => c.col)].join(",")];
  for (const t of dates) lines.push([new Date(t).toISOString().slice(0, 10), ...maps.map((m) => (m.has(t) ? String(m.get(t)) : ""))].join(","));
  const manifest = cols.map((c) => `- ${c.col}: ${c.def.label} [${c.def.source}:${c.def.code}], unit ${c.unit}, ${c.pts.length} obs, ${new Date(c.pts[0].t).toISOString().slice(0, 10)} → ${new Date(c.pts.at(-1)!.t).toISOString().slice(0, 10)}`).join("\n");

  const file = await ai().files.upload({ file: await toFile(Buffer.from(lines.join("\n")), "data.csv", { type: "text/csv" }) });
  const system = `You are a quantitative strategist at a top hedge fund building one publication-grade exhibit. You have a Python sandbox (pandas, numpy, scipy, statsmodels) and the uploaded file data.csv (wide: date + one column per series, blanks where a market was closed).
Do the analysis exactly as asked, with professional rigour:
- Align series on common dates before computing returns/changes. Equity/FX/commodity/crypto prices → log or simple returns; yields/rates/spreads (FRED DGS*, T10Y*, BAML*) → daily changes in bp, levels for conditioning. Crypto trades on weekends: align to the other series' trading days.
- Conditioning/regimes: classify by the PRIOR day's value of the conditioning variable unless told otherwise (no look-ahead).
- Report sample sizes (n) for every group. Confidence intervals: block or stationary bootstrap (≥1000 resamples, block ≈ 20 trading days) for time-series statistics unless asked otherwise. Fix the random seed.
- Rolling windows given in days mean trading days of the aligned sample.
- Never invent data; if something cannot be computed from the file, say so in facts.
Finish by printing exactly one line:  RESULT_JSON=<json>  with this shape (all numbers rounded sensibly, NaN → null):
{"kind":"bars|lines|scatter|table","headline":"message-first title ≤ 12 words","subtitle":"what is measured, units, sample, frequency","unit":"corr|%|bp|x|…",
 "categories":[...]            # bars: one per bar group (e.g. yield buckets)
 "x":[...]                     # lines: ISO dates or numbers (shared x)
 "xLabel":"", "yLabel":"",
 "series":[{"name":"","values":[...],"lo":[...],"hi":[...],"n":[...],"x":[...]}],   # lo/hi = CI bounds; n = sample counts; x only for scatter
 "table":{"columns":[...],"rows":[[...]]},   # always include the full numeric table behind the chart
 "refLines":[{"y":0,"label":""}],
 "facts":["F-style sentences with exact numbers, one fact each, ≤ 10"],
 "takeaways":["2–3 analyst bullets that cite facts like [F2]"],
 "method":"one sentence: returns definition, conditioning rule, CI method, sample period"}
Keep lines ≤ 600 points (downsample long daily series to weekly for display; compute on daily).`;
  const user = `${context ? `CONTEXT: ${context}\n` : ""}TASK: ${spec.task}\nDATA (data.csv):\n${manifest}\nToday: ${new Date().toISOString().slice(0, 10)}`;

  const messages: Anthropic.MessageParam[] = [{ role: "user", content: [{ type: "text", text: user }, { type: "container_upload", file_id: file.id }] }];
  let inTok = 0, outTok = 0, res: Anthropic.Message | null = null;
  const code: string[] = []; let stdout = "";
  try {
    for (let turn = 0; turn < 5; turn++) {
      // Follow-up turns must reuse the same container — a fresh one has no data.csv.
      const container: string | undefined = (res as Anthropic.Message | null)?.container?.id ?? undefined;
      res = await ai().messages.create({ model: WRITER_MODEL, max_tokens: 16000, system, messages, tools: [{ type: "code_execution_20260120", name: "code_execution" }], output_config: { effort: "medium" }, ...(container ? { container } : {}) });
      inTok += res.usage.input_tokens; outTok += res.usage.output_tokens;
      for (const b of res.content) {
        if (b.type === "server_tool_use") { const inp = b.input as { command?: string; code?: string; file_text?: string }; const c = inp.command ?? inp.code ?? inp.file_text; if (c) code.push(c); }
        if (b.type === "bash_code_execution_tool_result" && b.content.type === "bash_code_execution_result") stdout += `\n${b.content.stdout}`;
        if (b.type === "code_execution_tool_result" && "stdout" in b.content) stdout += `\n${(b.content as { stdout: string }).stdout}`;
      }
      const found = stdout.includes("RESULT_JSON=");
      if (res.stop_reason !== "pause_turn" && (found || turn >= 3)) break;
      messages.push({ role: "assistant", content: res.content });
      // The model sometimes writes the result in prose instead of printing it — numbers must come from stdout, so ask it to print.
      if (res.stop_reason !== "pause_turn") messages.push({ role: "user", content: "RESULT_JSON was not found in the program's stdout. Run code now that prints the single line RESULT_JSON=<json> with print() (compact JSON, no other output). Do not type the numbers yourself." });
    }
  } finally {
    ai().files.delete(file.id).catch(() => {});
  }
  const usage: Usage = { model: WRITER_MODEL, input: inTok, output: outTok, usd: (inTok * PRICE_IN + outTok * PRICE_OUT) / 1e6 };
  const line = stdout.split("\n").map((l) => l.slice(Math.max(0, l.indexOf("RESULT_JSON=")))).filter((l) => l.startsWith("RESULT_JSON=")).at(-1)?.trim();
  if (!line) {
    const said = res?.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join(" ").slice(0, 300);
    throw new Error(`The analysis did not produce a result.${said ? ` ${said}` : ""}`);
  }
  const parsed = ResultZ.safeParse(JSON.parse(line.slice("RESULT_JSON=".length).replace(/\bNaN\b/g, "null")));
  if (!parsed.success) throw new Error(`The analysis output was malformed: ${parsed.error.issues[0]?.message}`);
  const result: AnalysisResult = { ...parsed.data, task: spec.task, refs: spec.refs, start: spec.start };

  const lastT = Math.max(...cols.map((c) => c.pts.at(-1)!.t));
  const sources = [...new Set(cols.map((c) => (c.def.source === "FRED" ? "FRED (Federal Reserve Bank of St. Louis)" : c.def.source === "Yahoo" ? "Yahoo Finance" : "User data")))].join(", ");
  const config: ChartConfig = {
    title: result.headline, chartType: "custom", series: cols.map((c, i) => ({ ...c.def, id: `s${i + 1}` })), derived: [], range: "MAX", start: spec.start || undefined,
    transform: "level", currency: "native", options: { recessions: false, endLabels: false, logScale: false, legend: "top", gridlines: true }, annotations: [],
  };
  const built: BuiltChart = {
    config, series: [], rows: [], stats: [], facts: result.facts.map((t, i) => ({ id: `F${i + 1}`, text: t })),
    subtitle: result.subtitle, sourceLine: `Source: ${sources}; Yulian Syrotych calculations. ${result.method ? `Method: ${result.method.replace(/\.$/, "")}. ` : ""}Data as of ${new Date(lastT).toISOString().slice(0, 10)}.`,
    recessions: [], xKind: "time", refLines: [], warnings, analysis: result, code,
  };
  return { built, usage, code, warnings };
}

export function analysisCommentary(b: BuiltChart) {
  const a = b.analysis!;
  return { headline: a.headline, bullets: a.takeaways.map((t) => ({ text: t.replace(/\s*\[F\d+(?:\s*,\s*F\d+)*\]/g, ""), facts: [...t.matchAll(/F\d+/g)].map((m) => m[0]) })), followUps: [], model: WRITER_MODEL };
}
