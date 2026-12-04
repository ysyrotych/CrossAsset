import { NextRequest, NextResponse } from "next/server";
import { analysisCommentary, runAnalysis } from "@/lib/graphs/compute";
import type { CustomDataset } from "@/lib/graphs/types";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  try {
    const { task, refs, start = "", idea = "", custom = [] } = await req.json() as { task: string; refs: string[]; start?: string; idea?: string; custom?: CustomDataset[] };
    if (!task?.trim() || !refs?.length) return NextResponse.json({ error: "Nothing to compute." }, { status: 400 });
    const r = await runAnalysis({ task, refs, start }, custom, idea);
    return NextResponse.json({ built: r.built, commentary: analysisCommentary(r.built), usage: [r.usage] });
  } catch (e) {
    console.error("[graphs/analyze]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
