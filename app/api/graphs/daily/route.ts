import { NextRequest, NextResponse } from "next/server";
import { fetchRaw } from "@/lib/graphs/data";
import type { Source } from "@/lib/graphs/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Daily history for figure calculations: Yahoo adjusted closes (dividends reinvested) and FRED levels.
// Only completed sessions: a bar stamped today is dropped until after the US close (21:30 UTC).
export async function POST(req: NextRequest) {
  try {
    const { refs, start } = (await req.json()) as { refs: string[]; start: string };
    if (!Array.isArray(refs) || !refs.length) return NextResponse.json({ error: "No series requested." }, { status: 400 });
    const s = /^\d{4}-\d{2}-\d{2}$/.test(start ?? "") ? Date.parse(`${start}T00:00:00Z`) : Date.UTC(2015, 0, 1);
    const now = new Date();
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const closed = now.getUTCHours() * 60 + now.getUTCMinutes() >= 21 * 60 + 30;
    const series = await Promise.all(refs.slice(0, 24).map(async (ref) => {
      const [src, ...rest] = ref.split(":"); const code = rest.join(":");
      if (src !== "Yahoo" && src !== "FRED") return { ref, error: "Unknown source" };
      try {
        const raw = await fetchRaw(src as Source, code, s, [], "1d");
        const pts = raw.points.filter((p) => p.t < today || (p.t === today && closed && src === "Yahoo"));
        return { ref, name: raw.name ?? code, currency: raw.currency, t: pts.map((p) => p.t), v: pts.map((p) => p.v) };
      } catch (e) { return { ref, error: e instanceof Error ? e.message : String(e) }; }
    }));
    return NextResponse.json({ series });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
