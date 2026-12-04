import { NextRequest, NextResponse } from "next/server";
import { buildChart } from "@/lib/graphs/data";
import { analysisCommentary, runAnalysis } from "@/lib/graphs/compute";
import { analyse, describeChange, refine, type ChatTurn, type Usage } from "@/lib/graphs/llm";
import type { BuiltChart, ChartConfig, Commentary, CustomDataset } from "@/lib/graphs/types";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const dataKey = (c: ChartConfig) => JSON.stringify([c.series, c.derived, c.range, c.start, c.transform, c.currency, c.chartType, c.snapshotMetric, c.events, c.eventWindow, c.options.bands]);

export async function POST(req: NextRequest) {
  try {
    const { config, message, custom = [], idea = "", headline = "", commentary = null, history = [], analysisBuilt = null } = await req.json() as {
      config: ChartConfig; message: string; custom?: CustomDataset[]; idea?: string; headline?: string; commentary?: Commentary | null; history?: ChatTurn[]; analysisBuilt?: BuiltChart | null;
    };
    if (!message?.trim()) return NextResponse.json({ error: "Say what to change." }, { status: 400 });
    // Computed exhibits can't be rebuilt from the spec; the client sends the result it is showing.
    const current = config.chartType === "custom" && analysisBuilt?.analysis ? analysisBuilt : await buildChart(config, custom);
    const r = await refine(config, message.trim(), custom, { idea, headline, commentary, history: history.slice(-10), current });
    const usage: Usage[] = [r.usage];

    if (r.intent === "compute") {
      const c = r.compute;
      const a = await runAnalysis({ task: c.task || message, refs: c.refs.length ? c.refs : config.series.map((s) => `${s.source}:${s.code}`), start: c.start }, custom,
        `${idea}\nConversation: ${history.slice(-4).map((t) => t.text).join(" | ")}\nLatest request: ${message}`);
      usage.push(a.usage);
      return NextResponse.json({ built: a.built, commentary: analysisCommentary(a.built), reply: r.reply, answer: r.answer, headline: a.built.analysis?.headline ?? "",
        changes: ["Computed in Python", `${a.built.analysis?.kind ?? ""}`].filter(Boolean), suggestions: r.suggestions, warnings: a.warnings, usage });
    }

    if (r.intent === "answer" && r.annotations.mode === "keep") {
      return NextResponse.json({ built: null, commentary: null, reply: r.reply, answer: r.answer, headline: r.headline, changes: [], suggestions: r.suggestions, warnings: [], usage });
    }
    const changedData = dataKey(r.config) !== dataKey(config);
    r.config.annotations = r.annotations.mode === "replace" ? r.annotations.items.slice(0, 4).map((a) => ({ date: a.date, label: a.label.slice(0, 32) }))
      : r.annotations.mode === "clear" || changedData ? [] : config.annotations;
    const built = changedData ? await buildChart(r.config, custom) : { ...current, config: { ...current.config, ...r.config } };
    if (!built.rows.length && !built.snapshot?.length) {
      return NextResponse.json({ error: `That change returned no data. ${built.warnings.join(" ")}` }, { status: 422 });
    }
    // Snap user-requested callouts to real data dates.
    if (r.annotations.mode === "replace" && built.rows.length) {
      const ts = built.rows.map((x) => x.t as number);
      built.config.annotations = built.config.annotations.flatMap((a) => {
        const t = Date.parse(`${a.date}T00:00:00Z`);
        if (!isFinite(t) || t < ts[0] || t > ts.at(-1)!) return [];
        const near = ts.reduce((best, x) => (Math.abs(x - t) < Math.abs(best - t) ? x : best), ts[0]);
        return [{ date: new Date(near).toISOString().slice(0, 10), label: a.label }];
      });
    }
    let newCommentary = null;
    if (changedData) { // only pay for new words when the numbers changed
      const a = await analyse(built, `${idea}\nLatest request: ${message}`);
      newCommentary = a.commentary;
      if (r.annotations.mode !== "replace") built.config = { ...built.config, annotations: a.annotations };
      usage.push(a.usage);
    }
    return NextResponse.json({ built, commentary: newCommentary, reply: r.reply, answer: r.answer, headline: r.headline,
      changes: describeChange(config, built.config), suggestions: r.suggestions, warnings: [...r.warnings, ...built.warnings.filter((w) => !current.warnings.includes(w))], usage });
  } catch (e) {
    console.error("[graphs/refine]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
