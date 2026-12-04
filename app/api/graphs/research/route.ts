import { NextRequest, NextResponse } from "next/server";
import { analystAgent, buildChartSpec } from "@/lib/graphs/agents";
import { resolveAllSeries } from "@/lib/graphs/dataSources";
import type { ResearchRequest } from "@/lib/graphs/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json() as ResearchRequest;
    if (!body.proposal) {
      return NextResponse.json({ error: "proposal is required" }, { status: 400 });
    }

    const { proposal, house_style, branding, custom_data, user_feedback } = body;

    // Apply any user feedback refinement to series if present
    // (Refinement handled client-side via /api/graphs/refine; here we just build)

    // 1. Fetch all data in parallel (no AI, deterministic)
    const resolvedSeries = await resolveAllSeries(
      proposal.series,
      proposal.timeframe_years ?? 5,
      custom_data
    );

    // 2. Run analyst agent (Haiku for simple, Sonnet for complex)
    const analystOutput = await analystAgent(
      proposal,
      resolvedSeries.map((s) => ({
        id: s.id,
        label: s.label,
        latest_value: s.latest_value,
        latest_date: s.latest_date,
        data: s.data.slice(-36), // last 36 points for context window efficiency
      })),
      house_style ?? "crossasset"
    );

    // 3. Merge feedback into insight if provided
    if (user_feedback) {
      analystOutput.insight_text = `${analystOutput.insight_text} [Refined: ${user_feedback}]`;
    }

    // 4. Assemble final chart spec
    const chartSpec = buildChartSpec(
      body,
      resolvedSeries,
      analystOutput,
      proposal.exhibit_number ?? 1
    );

    const totalTokens = resolvedSeries.length; // placeholder; real count from agent calls

    return NextResponse.json({
      chart_spec: chartSpec,
      model_used: proposal.difficulty === "simple" ? "claude-haiku-4-5-20251001" : "claude-sonnet-4-6",
      tokens_used: totalTokens,
    });
  } catch (e) {
    console.error("[graphs/research]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
