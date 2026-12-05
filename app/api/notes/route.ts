import { NextRequest, NextResponse } from "next/server";
import { buildVoice, generate, humanize, ideas, learnPeers, replies, strategy, type Ctx, type GenMode, type PeerInput } from "@/lib/substack/notes-llm";
import { marketFacts, notes, posts, profile, searchCreators } from "@/lib/substack/platform";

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
      case "facts": return NextResponse.json({ facts: await marketFacts((b.extra as string[]) ?? []) });
      case "voice": return NextResponse.json(await buildVoice(ctx));
      case "generate": {
        const mode = (b.mode as GenMode) ?? "daily";
        const facts = mode === "daily" || b.withFacts ? await marketFacts((b.extra as string[]) ?? []) : "";
        const r = await generate(ctx, mode, { count: Number(b.count) || 6, formats: (b.formats as string[]) ?? [], facts, doc: b.doc as string, docName: b.docName as string, brief: b.brief as string, today: today() });
        return NextResponse.json({ ...r, facts });
      }
      case "humanize": return NextResponse.json(await humanize(ctx, String(b.text), String(b.instruction ?? "")));
      case "peers": return NextResponse.json(await learnPeers(ctx, b.peers as PeerInput[]));
      case "replies": return NextResponse.json(await replies(ctx, b.items as { handle: string; body: string; url: string }[]));
      case "strategy": return NextResponse.json(await strategy(ctx, String(b.analytics ?? ""), today()));
      case "ideas": return NextResponse.json(await ideas(ctx, await marketFacts(), String(b.focus ?? "")));
      default: return NextResponse.json({ error: `Unknown action ${b.action}` }, { status: 400 });
    }
  } catch (e) {
    console.error("[notes]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
