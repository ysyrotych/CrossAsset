import { NextRequest, NextResponse } from "next/server";
import { freeFromText, freeRefine, resolveMarket } from "@/lib/graphs/freeform";
import type { FreeSpec } from "@/lib/graphs/freeform-types";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

export async function POST(req: NextRequest) {
  try {
    const b = await req.json() as { action: "build" | "refine" | "resolve"; text?: string; hint?: string; spec?: FreeSpec; instruction?: string };
    if (b.action === "build") {
      if (!b.text?.trim()) return NextResponse.json({ error: "Paste the text or numbers to chart." }, { status: 400 });
      const r = await freeFromText(b.text, b.hint ?? "");
      return NextResponse.json({ spec: await resolveMarket(r.spec), usage: r.usage });
    }
    if (b.action === "refine" && b.spec) {
      const r = await freeRefine(b.spec, b.instruction ?? "");
      const changedMarket = JSON.stringify(r.spec.market) !== JSON.stringify(b.spec.market);
      return NextResponse.json({ spec: changedMarket ? await resolveMarket(r.spec) : r.spec, usage: r.usage });
    }
    if (b.action === "resolve" && b.spec) return NextResponse.json({ spec: await resolveMarket(b.spec) });
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  } catch (e) {
    console.error("[graphs/freeform]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
