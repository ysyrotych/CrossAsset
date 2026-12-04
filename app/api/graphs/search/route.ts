import { NextRequest, NextResponse } from "next/server";
import { retrieve } from "@/lib/graphs/catalog";
import { searchSeries } from "@/lib/graphs/data";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return NextResponse.json({ results: [] });
  const local = retrieve(q, 8, true).map((e) => ({ source: e.source, code: e.code, label: e.label, detail: `${e.region} · ${e.unit}${e.ccy ? ` · ${e.ccy}` : ""} · verified` }));
  const live = await searchSeries(q).catch(() => []);
  const seen = new Set(local.map((r) => `${r.source}:${r.code}`));
  return NextResponse.json({ results: [...local, ...live.filter((r) => !seen.has(`${r.source}:${r.code}`))].slice(0, 14) });
}
