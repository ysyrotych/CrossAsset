import { NextRequest, NextResponse } from "next/server";
import { ideaAgent } from "@/lib/graphs/agents";
import type { IdeaRequest } from "@/lib/graphs/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json() as IdeaRequest;
    if (!body.idea?.trim()) {
      return NextResponse.json({ error: "idea is required" }, { status: 400 });
    }

    const result = await ideaAgent(body.idea, body.enabled_sources ?? ["FRED", "YahooFinance"]);

    return NextResponse.json({
      thesis_summary: result.thesis_summary,
      timeframe: result.timeframe,
      proposals: result.proposals,
      model_used: "claude-haiku-4-5-20251001",
      tokens_used: result.tokens,
    });
  } catch (e) {
    console.error("[graphs/idea]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
