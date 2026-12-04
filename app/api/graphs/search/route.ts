import { NextRequest, NextResponse } from "next/server";
import { retrieve } from "@/lib/graphs/catalog";
import { searchSeries } from "@/lib/graphs/data";

const STOPW = new Set("the a an of and or vs to in on for price prices chart index stock stocks share shares".split(" "));

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return NextResponse.json({ results: [] });
  const local = retrieve(q, 8, true).map((e) => ({ source: e.source, code: e.code, label: e.label, detail: `${e.region} · ${e.unit}${e.ccy ? ` · ${e.ccy}` : ""} · verified` }));
  const live = await searchSeries(q).catch(() => []);
  const seen = new Set(local.map((r) => `${r.source}:${r.code}`));
  const rest = live.filter((r) => !seen.has(`${r.source}:${r.code}`));
  const Q = q.toUpperCase(), ql = q.toLowerCase();
  const words = ql.split(/[\s/]+/).filter((w) => w.length > 1 && !STOPW.has(w));
  // A dated contract ("Nasdaq 100 Dec 26", "Crude Oil TAS Futures, Jan-2027", NQZ26) has months of history: never promote it.
  const dated = (r: { code: string; label: string }) => /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[- ,]?'?\d{2,4}\b/i.test(r.label) || /^[A-Z]{1,4}[FGHJKMNQUVXZ]\d{2}(\.|$)/.test(r.code);
  // When the verified catalog already covers the query ("gold", "nasdaq 100", "cpi"), it wins over live name matches
  // (Barrick's ticker GOLD, CPI Aerostructures). Otherwise an exact ticker, then a name that starts with the query.
  const covers = local.some((r) => r.code.toUpperCase() === Q || (words.length > 0 && words.every((w) => r.label.toLowerCase().includes(w))));
  const byCode = rest.filter((r) => r.code.toUpperCase() === Q);
  const byName = covers ? [] : rest.filter((r) => !byCode.includes(r) && !dated(r) && r.label.toLowerCase().replace(/^the\s+/, "").startsWith(ql));
  const head = covers ? [...local.filter((r) => r.code.toUpperCase() === Q), ...local.filter((r) => r.code.toUpperCase() !== Q), ...byCode] : [...byCode, ...byName, ...local];
  const tail = rest.filter((r) => !head.includes(r));
  return NextResponse.json({ results: [...head, ...tail.filter((r) => !dated(r)), ...tail.filter(dated)].slice(0, 14) });
}
