import { NextRequest, NextResponse } from "next/server";
import { extractText, getDocumentProxy } from "unpdf";
import { flow } from "@/lib/graphs/llm";
import type { FlowKind } from "@/lib/graphs/types";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

const MAX_DOC_CHARS = 400_000; // ~100k tokens — far more than any primer; larger docs are rejected, not truncated

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData();
    const kind = (form.get("kind") as FlowKind) || "business_model";
    const description = String(form.get("description") ?? "");
    const file = form.get("file");
    let document = String(form.get("text") ?? "");
    let pages = 0;
    if (file && typeof file !== "string") {
      const buf = new Uint8Array(await file.arrayBuffer());
      if (file.name.toLowerCase().endsWith(".pdf")) {
        const pdf = await getDocumentProxy(buf);
        const out = await extractText(pdf, { mergePages: true });
        document = out.text; pages = out.totalPages;
      } else {
        document = new TextDecoder().decode(buf);
      }
    }
    document = document.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    if (document.length > MAX_DOC_CHARS) {
      return NextResponse.json({ error: `Document is ${Math.round(document.length / 1000)}k characters; the limit is ${MAX_DOC_CHARS / 1000}k. Upload the relevant section.` }, { status: 413 });
    }
    if (!description.trim() && !document) return NextResponse.json({ error: "Describe the diagram or attach a document." }, { status: 400 });
    const { spec, usage } = await flow(kind, description, document);
    return NextResponse.json({ spec, usage: [usage], document: document ? { chars: document.length, pages } : null });
  } catch (e) {
    console.error("[graphs/flow]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
