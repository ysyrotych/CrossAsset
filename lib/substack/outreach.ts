// Daily reply engine: finds 10 rising finance creators and 10 big ones, each with one fresh Note or free post
// that ANYONE can comment on (no paid or subscriber-only gate), so a reply is never blocked.
// Sources: Substack profile search over rotating finance queries (gives follower counts directly) and the
// Finance category leaderboard (big publications). Everything is public JSON; no login.


const UA = { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36", Accept: "application/json" };
// Substack rate-limits bursts (HTTP 429), so requests are throttled, retried with backoff and cached.
const cache = new Map<string, { at: number; v: unknown }>();
let last = 0;
const gap = async () => { const wait = last + 180 - Date.now(); last = Math.max(Date.now(), last + 180); if (wait > 0) await new Promise((r) => setTimeout(r, wait)); };
async function get<T>(url: string, ttlMin = 60): Promise<T> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttlMin * 6e4) return hit.v as T;
  for (let k = 0; k < 4; k++) {
    await gap();
    const r = await fetch(url, { headers: UA, cache: "no-store" });
    if (r.status === 429) { await new Promise((res) => setTimeout(res, 1500 * 2 ** k)); continue; }
    if (!r.ok) throw new Error(`Substack ${r.status}`);
    const v = await r.json() as T; cache.set(url, { at: Date.now(), v }); return v;
  }
  throw new Error("Substack is rate-limiting; try again in a minute");
}

/** Tiers by Substack followers. Rising = small enough that a reply gets noticed and often answered. */
export const TIERS = { rising: { min: 80, max: 4000 }, big: { min: 15000, max: Infinity } } as const;
export type Tier = keyof typeof TIERS;

const QUERIES = [
  "portfolio", "diversification", "correlation", "risk management", "asset allocation", "macro", "markets", "investing",
  "stocks", "equity research", "valuation", "quant", "quantitative finance", "hedge fund", "fixed income", "bonds", "interest rates",
  "federal reserve", "economics", "european stocks", "emerging markets", "semiconductors", "ai stocks", "nvidia", "options",
  "value investing", "growth stocks", "dividend", "etf", "index funds", "behavioral finance", "market history", "finance student",
  "investment banking", "private equity", "venture capital", "commodities", "gold", "volatility", "trading", "stock analysis",
  "personal finance investing", "wealth", "fintech", "central banks", "inflation", "recession", "earnings", "capital markets", "financial history",
];
/** Words that show a note is actually about markets/money (so the reply can bring the writer's expertise). */
const TOPICAL = /\b(?:stock|shares?|market|invest|portfolio|valuation|earnings|revenue|margin|fed|rates?|yield|bond|inflation|recession|gdp|economy|economic|s&p|nasdaq|index|etf|fund|hedge|risk|volatil|correlat|divers|dividend|price|capital|equity|debt|credit|bank|crypto|bitcoin|gold|oil|commodit|trade|tariff|dollar|euro|currency|quant|alpha|beta|return|compound|buffett|munger|ipo|m&a|buyout|private equity|venture|nvidia|apple|tesla|ai capex|semiconductor|chip|\$[A-Z]{1,5}\b|\d+(?:\.\d+)?%)/gi;
const topical = (t: string) => new Set((t.match(TOPICAL) ?? []).map((m) => m.toLowerCase().replace(/\d+(?:\.\d+)?%/, "pct"))).size >= 2;
const FINANCE = /\b(?:financ\w*|invest\w*|markets?|stocks?|equit(?:y|ies)|macro|econom\w*|portfolios?|quant\w*|trading|traders?|funds?|capital|bonds?|valuations?|assets?|wealth|money|hedge|dividends?|etfs?|options|crypto|commodit\w*|banking|earnings|compounding|alpha|yields?|fed)\b/i;

export interface Candidate { id?: number; handle: string; name: string; bio: string; photo: string; publication: string | null; followers: number | null; subscribers: string | null }
export interface Target extends Candidate {
  tier: Tier; kind: "note" | "post"; targetId: string; url: string; date: string; text: string; title?: string;
  likes: number; replies: number; relevance: number;
}

const dayNum = (d: string) => Math.floor(Date.parse(d) / 864e5);
function seeded(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const shuffle = <T>(xs: T[], r: () => number) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
async function pool<T, R>(xs: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => { while (i < xs.length) { const k = i++; out[k] = await f(xs[k]); } }));
  return out;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
async function search(q: string, page: number): Promise<Candidate[]> {
  const d = await get<any>(`https://substack.com/api/v1/profile/search?query=${encodeURIComponent(q)}&page=${page}`, 24 * 60);
  return (d.results ?? []).map((u: any) => ({
    id: u.id, handle: u.handle, name: u.name, bio: u.bio ?? "", photo: u.photo_url ?? "",
    publication: u.primaryPublication?.name ?? null, followers: typeof u.followerCount === "number" ? u.followerCount : null,
    subscribers: u.subscriberCount != null ? String(u.subscriberCount) : null,
  }));
}
async function lookup(h: string): Promise<Candidate> {
  const d = await get<any>(`https://substack.com/api/v1/user/${encodeURIComponent(h)}/public_profile`, 24 * 60);
  return { id: d.id, handle: d.handle, name: d.name, bio: d.bio ?? "", photo: d.photo_url ?? "", publication: d.primaryPublication?.name ?? null,
    followers: typeof d.followerCount === "number" ? d.followerCount : null, subscribers: d.subscriberCountString ?? d.rough_num_free_subscribers ?? null };
}
async function leaderboard(page: number): Promise<string[]> {
  const d = await get<any>(`https://substack.com/api/v1/category/public/153/all?page=${page}`, 24 * 60);
  return (d.publications ?? []).map((p: any) => p.author_handle).filter(Boolean);
}

/** The newest thing by this creator that anyone can comment on: a Note with replies open to everyone, or a free post with open comments. */
async function commentable(userId: number, maxAgeDays: number): Promise<Omit<Target, keyof Candidate | "tier" | "relevance"> | null> {
  const d = await get<any>(`https://substack.com/api/v1/reader/feed/profile/${userId}`, 90);
  const cutoff = Date.now() - maxAgeDays * 864e5;
  for (const it of d.items ?? []) {
    const type = it.context?.type, c = it.comment, p = it.post;
    if (type === "note" && c && String(c.user_id) === String(userId)) {
      if (c.reply_minimum_role && c.reply_minimum_role !== "everyone") continue; // subscriber-only replies
      if (c.language && !String(c.language).startsWith("en")) continue;
      if (Date.parse(c.date) < cutoff) return null;
      const body = String(c.body ?? "").trim();
      if (body.length < 60 || !topical(body)) continue; // nothing to reply to, or off-topic (poems, motivation)
      return { kind: "note", targetId: String(c.id), url: `https://substack.com/@${c.handle}/note/c-${c.id}`, date: c.date, text: body, likes: c.reaction_count ?? 0, replies: c.children_count ?? 0 };
    }
    if (type === "post" && p) {
      if (Date.parse(p.post_date) < cutoff) return null;
      if (p.audience !== "everyone" || p.write_comment_permissions !== "everyone") continue; // paywalled or paid-only comments
      if (p.language && !String(p.language).startsWith("en")) continue;
      if (!topical(`${p.title} ${p.subtitle ?? ""} ${p.truncated_body_text ?? ""}`)) continue;
      return { kind: "post", targetId: String(p.id), url: `${p.canonical_url}/comments`, date: p.post_date, title: p.title, text: [p.subtitle, p.truncated_body_text].filter(Boolean).join("\n"), likes: p.reaction_count ?? 0, replies: p.comment_count ?? 0 };
    }
  }
  return null;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

const relevance = (c: Candidate, focus: RegExp | null) => {
  const t = `${c.name} ${c.bio} ${c.publication ?? ""}`;
  return (FINANCE.test(t) ? 2 : 0) + (focus?.test(t) ? 2 : 0) + (c.publication ? 1 : 0) + (c.bio.length > 30 ? 0.5 : 0);
};

/**
 * Today's queue. `exclude` = handles never to show (the writer, people they're subscribed to / follow);
 * `shown` = handle → day last served. Rising creators are never repeated; big ones come back after 30 days.
 */
export async function daily(opts: { day: string; self: string; exclude: string[]; shown: Record<string, string>; perTier?: number; focus?: string }) {
  const per = opts.perTier ?? 10, dn = dayNum(opts.day), rand = seeded(dn * 7919 + 13);
  const ex = new Set([opts.self, ...opts.exclude].map((h) => h.toLowerCase().replace(/^@/, "")));
  const fresh = (h: string, tier: Tier) => {
    const last = opts.shown[h.toLowerCase()];
    return !ex.has(h.toLowerCase()) && (!last || (tier === "big" && dn - dayNum(last) >= 30));
  };
  const focus = opts.focus ? new RegExp(opts.focus.split(/[,;]+/).map((s) => s.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).filter(Boolean).join("|"), "i") : null;

  // Rotate through the query list so each day searches a different slice of finance Substack.
  const qs = shuffle(QUERIES, rand).slice(0, 10);
  const lbPages = shuffle(Array.from({ length: 16 }, (_, i) => i), rand).slice(0, 2);
  const [lists, lb] = await Promise.all([
    pool(qs.flatMap((q) => [0, 1].map((p) => [q, p] as const)), 3, ([q, p]) => search(q, p).catch(() => [] as Candidate[])),
    pool(lbPages, 3, (p) => leaderboard(p).catch(() => [] as string[])),
  ]);
  const byHandle = new Map<string, Candidate>();
  for (const c of lists.flat()) if (c.handle && !byHandle.has(c.handle.toLowerCase())) byHandle.set(c.handle.toLowerCase(), c);

  // Leaderboard authors arrive without counts; look up the ones we don't already know.
  const unknown = [...new Set(lb.flat().map((h) => h.toLowerCase()))].filter((h) => !byHandle.has(h) && !ex.has(h) && !opts.shown[h]).slice(0, 25);
  const prof = await pool(unknown, 3, (h) => lookup(h).catch(() => null));
  for (const p of prof) if (p?.handle) byHandle.set(p.handle.toLowerCase(), p);

  const all = [...byHandle.values()];
  const pick = async (tier: Tier) => {
    const { min, max } = TIERS[tier];
    const cands = all.filter((c) => c.id && c.followers != null && c.followers >= min && c.followers < max && fresh(c.handle, tier))
      .map((c) => ({ c, r: relevance(c, focus) + rand() * 1.5 }))
      .filter((x) => x.r >= 2)
      .sort((a, b) => b.r - a.r)
      .map((x) => x.c);
    const out: Target[] = [];
    // Check feeds in batches until we have enough creators with something open to comment on.
    for (let i = 0; i < cands.length && out.length < per; i += 8) {
      const batch = cands.slice(i, i + 8);
      const got = await pool(batch, 3, async (c) => { try { return { c, t: await commentable(c.id!, tier === "big" ? 3 : 6) }; } catch { return { c, t: null }; } });
      for (const { c, t } of got) if (t && out.length < per) out.push({ ...c, ...t, tier, relevance: relevance(c, focus) });
    }
    return { targets: out, pool: cands.length };
  };
  const [rising, big] = await Promise.all([pick("rising"), pick("big")]);
  return { rising: rising.targets, big: big.targets, scanned: all.length, pools: { rising: rising.pool, big: big.pool } };
}
