import { NextRequest, NextResponse } from "next/server";
import { buildVoice, generate, humanize, ideas, learnPeers, replies, strategy, type Ctx, type GenMode, type PeerInput, type ReplyItem } from "@/lib/substack/notes-llm";
import { marketFacts, notes, posts, profile, searchCreators } from "@/lib/substack/platform";
import { CONCEPTS, anniversaries, headlines, movers, mysteryStock, unusual } from "@/lib/substack/sources";
import type { Pool } from "@/lib/substack/notes-llm";
import { daily } from "@/lib/substack/outreach";

// Topic pool for the planner: unusual movers across ~90 instruments, real headlines, a mystery-stock dossier,
// uncovered concepts and anniversaries, all filtered against what the writer posted recently.
async function buildPool(recent: string[], formats: string[]): Promise<Pool> {
  const recentText = recent.join("\n");
  const wantMystery = !formats.length || formats.includes("guess_stock");
  const [ms, hs, mystery] = await Promise.all([movers(), headlines().catch(() => []), wantMystery ? mysteryStock(recentText) : Promise.resolve(null)]);
  const u = unusual(ms, recentText);
  const low = recentText.toLowerCase();
  const concepts = CONCEPTS.filter((c) => !c.split(/[ (),]+/).filter((w) => w.length > 5).some((w) => low.includes(w.toLowerCase()))).sort(() => Math.random() - 0.5).slice(0, 12);
  return {
    movers: u.picked.map((m) => m.text).join("\n"),
    leaders: [`Leaders: ${u.leaders.map((m) => `${m.name} ${(m.ytd! * 100).toFixed(1)}%`).join(", ")}`, `Laggards: ${u.laggards.map((m) => `${m.name} ${(m.ytd! * 100).toFixed(1)}%`).join(", ")}`].join("\n"),
    headlines: hs.join("\n"), mystery, concepts, anniversaries: anniversaries(),
  };
}

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const today = () => new Date().toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "America/New_York" });

// One endpoint, many actions: the Notes Generator is a single workspace and every action shares the creator context.
export async function POST(req: NextRequest) {
  try {
    const b = await req.json() as Record<string, unknown> & { action: string; ctx?: Ctx };
    const ctx = b.ctx as Ctx;
    switch (b.action) {
      case "sync": {
        // Pull the writer's live Substack: profile stats, every recent Note with engagement, and full article text.
        const p = await profile(String(b.handle));
        const [ns, ps] = await Promise.all([notes(p.id, 6), p.publication ? posts(p.publication.url, 20).catch(() => []) : Promise.resolve([])]);
        return NextResponse.json({ profile: p, notes: ns, posts: ps });
      }
      case "peer": {
        const p = await profile(String(b.handle));
        const ns = await notes(p.id, 3);
        return NextResponse.json({ profile: p, notes: ns });
      }
      case "search": {
        const qs = (b.queries as string[]) ?? [];
        const lists = await Promise.all(qs.map((q) => searchCreators(q).catch(() => [])));
        const seen = new Set<string>();
        const out = lists.flat().filter((u) => u.publication && !seen.has(u.handle) && seen.add(u.handle));
        return NextResponse.json({ results: out });
      }
      case "outreach": return NextResponse.json(await daily({
        day: String(b.day), self: String(b.self ?? ""), exclude: (b.exclude as string[]) ?? [],
        shown: (b.shown as Record<string, string>) ?? {}, perTier: Number(b.perTier) || 10, focus: String(b.focus ?? ""),
      }));
      case "facts": return NextResponse.json({ facts: await marketFacts((b.extra as string[]) ?? []) });
      case "voice": return NextResponse.json(await buildVoice(ctx));
      case "generate": {
        const mode = (b.mode as GenMode) ?? "daily";
        const recent = (b.recent as string[]) ?? [];
        const formats = (b.formats as string[]) ?? [];
        const pool = mode === "daily" ? await buildPool(recent, formats) : undefined;
        const facts = mode !== "daily" && b.withFacts ? await marketFacts((b.extra as string[]) ?? []) : "";
        const r = await generate(ctx, mode, { count: Number(b.count) || 6, formats, pool, facts, doc: b.doc as string, docName: b.docName as string, brief: b.brief as string, today: today(), recent, subscribeUrl: String(b.subscribeUrl ?? "") });
        const sheet = pool ? [pool.movers, pool.leaders, pool.headlines, pool.anniversaries.join("\n")].filter(Boolean).join("\n\n") : facts;
        return NextResponse.json({ ...r, facts: sheet });
      }
      case "humanize": return NextResponse.json(await humanize(ctx, String(b.text), String(b.instruction ?? "")));
      case "peers": return NextResponse.json(await learnPeers(ctx, b.peers as PeerInput[]));
      case "replies": return NextResponse.json(await replies(ctx, b.items as ReplyItem[]));
      case "strategy": return NextResponse.json(await strategy(ctx, String(b.analytics ?? ""), today()));
      case "ideas": {
        const pool = await buildPool((b.recent as string[]) ?? [], ["none"]);
        return NextResponse.json(await ideas(ctx, [pool.movers, pool.leaders, pool.headlines].join("\n\n"), String(b.focus ?? "")));
      }
      default: return NextResponse.json({ error: `Unknown action ${b.action}` }, { status: 400 });
    }
  } catch (e) {
    console.error("[notes]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
