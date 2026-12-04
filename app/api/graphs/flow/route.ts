import { NextRequest, NextResponse } from "next/server";
import { flowAgent } from "@/lib/graphs/agents";
import type { FlowRequest } from "@/lib/graphs/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json() as FlowRequest;
    if (!body.description?.trim()) {
      return NextResponse.json({ error: "description is required" }, { status: 400 });
    }

    const spec = await flowAgent(
      body.description,
      body.diagram_type ?? "business_model",
      body.branding,
      body.document_text
    );

    return NextResponse.json({ spec });
  } catch (e) {
    console.error("[graphs/flow]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
