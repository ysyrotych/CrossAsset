import { NextRequest, NextResponse } from "next/server";
import { previewSeries } from "@/lib/graphs/data";
import { plan, toConfig, type Usage } from "@/lib/graphs/llm";
import type { CustomDataset, Proposal } from "@/lib/graphs/types";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

export async function POST(req: NextRequest) {
  try {
    const { idea, custom = [], customOnly = false } = await req.json() as { idea: string; custom?: CustomDataset[]; customOnly?: boolean };
    if (!idea?.trim()) return NextResponse.json({ error: "Describe the idea you want to chart." }, { status: 400 });
    const p = await plan(idea.trim(), custom, customOnly && custom.length > 0);

    // Resolve refs and verify every proposal against live data before the user sees it.
    const proposals = (await Promise.all(p.proposals.slice(0, 4).map(async (raw, i): Promise<Proposal | null> => {
      const { config, warnings } = await toConfig(raw.chart, custom);
      if (!config.series.length) return null;
      const { built, preview } = await previewSeries(config, custom);
      if (!preview.some((s) => s.points.length > 1)) return null;
      const failed = built.series.filter((s) => s.error).map((s) => s.label);
      return { id: `p${i + 1}`, angle: raw.angle, config, preview, verified: failed.length === 0, warnings: [...warnings, ...built.warnings] };
    }))).filter((x): x is Proposal => !!x);

    const a = p.analysis;
    if (a?.needed && a.task.trim() && a.refs.length) {
      proposals.unshift({
        id: "pA", angle: `Computed exhibit — runs Python on the full daily history: ${a.task.length > 220 ? `${a.task.slice(0, 217)}…` : a.task}`,
        config: { title: a.title || p.thesis, chartType: "custom", series: [], derived: [], range: "MAX", start: a.start || undefined, transform: "level", currency: "native",
          options: { recessions: false, endLabels: false, logScale: false, legend: "top", gridlines: true }, annotations: [] },
        preview: [], verified: true, warnings: [], analysis: { task: a.task, refs: a.refs, start: a.start },
      });
    }
    if (!proposals.length) return NextResponse.json({ error: "No proposal could be backed by live data. Try naming the markets or series more explicitly." }, { status: 422 });
    const usage: Usage[] = [p.usage];
    return NextResponse.json({ thesis: p.thesis, proposals, usage });
  } catch (e) {
    console.error("[graphs/plan]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
