import { NextRequest, NextResponse } from "next/server";
import { buildChart } from "@/lib/graphs/data";
import { analyse, refine, type Usage } from "@/lib/graphs/llm";
import type { ChartConfig, CustomDataset } from "@/lib/graphs/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const dataKey = (c: ChartConfig) => JSON.stringify([c.series, c.derived, c.range, c.start, c.transform, c.currency, c.chartType, c.snapshotMetric]);

export async function POST(req: NextRequest) {
  try {
    const { config, message, custom = [], idea = "" } = await req.json() as { config: ChartConfig; message: string; custom?: CustomDataset[]; idea?: string };
    if (!message?.trim()) return NextResponse.json({ error: "Say what to change." }, { status: 400 });
    const r = await refine(config, message.trim(), custom);
    const changedData = dataKey(r.config) !== dataKey(config);
    r.config.annotations = changedData ? [] : config.annotations;
    const built = await buildChart(r.config, custom);
    if (!built.rows.length && !built.snapshot?.length) {
      return NextResponse.json({ error: `That change returned no data. ${built.warnings.join(" ")}` }, { status: 422 });
    }
    const usage: Usage[] = [r.usage];
    let commentary = null;
    if (changedData) { // only pay for new words when the numbers changed
      const a = await analyse(built, idea);
      commentary = a.commentary;
      built.config = { ...built.config, annotations: a.annotations };
      usage.push(a.usage);
    }
    return NextResponse.json({ built, commentary, reply: r.reply, headline: r.headline, warnings: r.warnings, usage });
  } catch (e) {
    console.error("[graphs/refine]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
