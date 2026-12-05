import { NextRequest, NextResponse } from "next/server";
import { extractText, getDocumentProxy } from "unpdf";
import * as XLSX from "xlsx";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX = 400_000;

// Document → plain text for Note extraction (PDF, spreadsheets, text/markdown/CSV/HTML). Same PDF reader as Logic Maps.
export async function POST(req: NextRequest) {
  try {
    const file = (await req.formData()).get("file");
    if (!file || typeof file === "string") return NextResponse.json({ error: "No file uploaded." }, { status: 400 });
    const buf = new Uint8Array(await file.arrayBuffer());
    const name = file.name.toLowerCase();
    let text = "", pages = 0;
    if (name.endsWith(".pdf")) {
      const out = await extractText(await getDocumentProxy(buf), { mergePages: false });
      pages = out.totalPages;
      text = (out.text as string[]).map((t, i) => `[p.${i + 1}]\n${t}`).join("\n\n");
    } else if (/\.(xlsx|xls)$/.test(name)) {
      const wb = XLSX.read(buf, { type: "array" });
      text = wb.SheetNames.map((s) => `## Sheet ${s}\n${XLSX.utils.sheet_to_csv(wb.Sheets[s])}`).join("\n\n");
    } else {
      text = new TextDecoder().decode(buf);
      if (/\.html?$/.test(name)) text = text.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ");
    }
    text = text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    if (!text) return NextResponse.json({ error: "No readable text in that file (scanned PDFs need OCR first)." }, { status: 422 });
    if (text.length > MAX) return NextResponse.json({ error: `Document is ${Math.round(text.length / 1000)}k characters; the limit is ${MAX / 1000}k. Upload the relevant section.` }, { status: 413 });
    return NextResponse.json({ name: file.name, text, pages, chars: text.length });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
