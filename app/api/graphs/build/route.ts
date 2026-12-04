import { NextRequest, NextResponse } from "next/server";
import { buildChart } from "@/lib/graphs/data";
import { analyse, type Usage } from "@/lib/graphs/llm";
import type { ChartConfig, CustomDataset } from "@/lib/graphs/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// analyze=false is the free path used by UI controls (range, transform, currency, options).
export async function POST(req: NextRequest) {
  try {
    const { config, custom = [], idea = "", analyze = false } = await req.json() as { config: ChartConfig; custom?: CustomDataset[]; idea?: string; analyze?: boolean };
    const built = await buildChart(config, custom);
    if (!built.rows.length && !built.snapshot?.length) {
      return NextResponse.json({ error: built.warnings.join(" ") || "No data returned for this chart." }, { status: 422 });
    }
    const usage: Usage[] = [];
    let commentary = null;
    if (analyze) {
      const a = await analyse(built, idea);
      commentary = a.commentary;
      if (!config.annotations.length) built.config = { ...config, annotations: a.annotations };
      usage.push(a.usage);
    }
    return NextResponse.json({ built, commentary, usage });
  } catch (e) {
    console.error("[graphs/build]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
