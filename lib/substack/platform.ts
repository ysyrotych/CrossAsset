// Server-side Substack reader: public profile, Notes feed (with engagement), and published posts, for the
// user and for peer creators. Uses Substack's public JSON endpoints, the same ones the web app reads.
// Plus a small live-market fact sheet built on the Graph Builder's data layer so daily Notes cite real numbers.

import { fetchRaw } from "@/lib/graphs/data";

const UA = { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36", Accept: "application/json" };
const get = async <T>(url: string): Promise<T> => {
  const r = await fetch(url, { headers: UA, cache: "no-store" });
  if (!r.ok) throw new Error(`Substack ${r.status} for ${new URL(url).pathname}`);
  return r.json() as Promise<T>;
};

export interface Profile {
  id: number; handle: string; name: string; bio: string; photo: string;
  subscribers: number | null; subscriberText: string; followers: number | null;
  publication: { name: string; subdomain: string; url: string; heroText: string } | null;
}
export interface Note { id: string; date: string; body: string; likes: number; restacks: number; replies: number; hasImage: boolean; url: string }
export interface Post { id: number; date: string; title: string; subtitle: string; slug: string; url: string; words: number; likes: number; comments: number; restacks: number; text: string }

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function profile(handle: string): Promise<Profile> {
  const h = handle.trim().replace(/^@/, "").replace(/^https?:\/\/(?:substack\.com\/@)?/, "").replace(/\.substack\.com.*$/, "").replace(/\/.*$/, "");
  const d = await get<any>(`https://substack.com/api/v1/user/${encodeURIComponent(h)}/public_profile`);
  const p = d.primaryPublication;
  return {
    id: d.id, handle: d.handle, name: d.name, bio: d.bio ?? "", photo: d.photo_url ?? "",
    subscribers: typeof d.subscriberCount === "number" ? d.subscriberCount : Number(d.subscriberCountNumber) || null,
    subscriberText: d.subscriberCountString ?? d.rough_num_free_subscribers ?? "",
    followers: typeof d.followerCount === "number" ? d.followerCount : null,
    publication: p ? { name: p.name, subdomain: p.subdomain, url: p.custom_domain ? `https://${p.custom_domain}` : `https://${p.subdomain}.substack.com`, heroText: p.hero_text ?? "" } : null,
  };
}

export async function notes(userId: number, pages = 4): Promise<Note[]> {
  const out: Note[] = [];
  let cursor = "";
  for (let i = 0; i < pages; i++) {
    const d = await get<any>(`https://substack.com/api/v1/reader/feed/profile/${userId}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
    for (const it of d.items ?? []) {
      const c = it.comment;
      if (!c || it.context?.type !== "note" || String(c.user_id) !== String(userId)) continue; // own notes only, not restacks
      out.push({
        id: String(c.id), date: c.date, body: String(c.body ?? "").trim(),
        likes: c.reaction_count ?? 0, restacks: c.restacks ?? 0, replies: c.children_count ?? 0,
        hasImage: (c.attachments ?? []).some((a: any) => a.type === "image"), url: `https://substack.com/@${c.handle}/note/c-${c.id}`,
      });
    }
    if (!d.nextCursor) break;
    cursor = d.nextCursor;
  }
  return out.filter((n) => n.body || n.hasImage);
}

const strip = (html: string) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<\/(p|h\d|li|blockquote)>/g, "\n").replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#8217;|&rsquo;/g, "’").replace(/&#8220;|&#8221;|&quot;/g, "\"").replace(/&#\d+;/g, "")
  .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim();

export async function posts(pubUrl: string, limit = 12): Promise<Post[]> {
  const d = await get<any>(`${pubUrl.replace(/\/$/, "")}/api/v1/posts?limit=${limit}`);
  return (d.posts ?? d ?? []).filter((p: any) => p.type === "newsletter" || p.type === "thread" || !p.type).map((p: any) => ({
    id: p.id, date: p.post_date, title: p.title, subtitle: p.subtitle ?? "", slug: p.slug, url: p.canonical_url,
    words: p.wordcount ?? 0, likes: p.reaction_count ?? 0, comments: p.comment_count ?? 0, restacks: p.restacks ?? 0,
    text: strip(p.body_html ?? p.truncated_body_text ?? ""),
  }));
}

export async function searchCreators(q: string) {
  const d = await get<any>(`https://substack.com/api/v1/profile/search?query=${encodeURIComponent(q)}&page=0`);
  return (d.results ?? []).map((u: any) => ({
    handle: u.handle, name: u.name, bio: u.bio ?? "", photo: u.photo_url ?? "",
    publication: u.primaryPublication?.name ?? null, followers: u.followerCount ?? null, subscribers: u.subscriberCount ?? null,
  }));
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// ── Live market facts (real numbers for daily Notes) ─────────────────────────

export const WATCH: [string, string][] = [
  ["^GSPC", "S&P 500"], ["^NDX", "Nasdaq 100"], ["^STOXX", "STOXX Europe 600"], ["^VIX", "VIX"], ["^TNX", "US 10Y Treasury yield (%)"],
  ["DX-Y.NYB", "US dollar index"], ["GC=F", "Gold"], ["CL=F", "WTI crude"], ["BTC-USD", "Bitcoin"], ["NVDA", "Nvidia"],
  ["LLY", "Eli Lilly"], ["NVO", "Novo Nordisk"], ["CRWV", "CoreWeave"], ["RSP", "S&P 500 equal weight"], ["SPY", "SPY"],
];

export async function marketFacts(extra: string[] = []) {
  const start = Date.now() - 400 * 864e5;
  const list = [...WATCH, ...extra.filter(Boolean).map((t): [string, string] => [t.trim().toUpperCase(), t.trim().toUpperCase()])];
  const rows = await Promise.all(list.map(async ([code, label]) => {
    try {
      const { points } = await fetchRaw("Yahoo", code, start, [], "1d");
      if (points.length < 30) return null;
      const last = points.at(-1)!, v = last.v;
      const back = (days: number) => { const t = last.t - days * 864e5; const p = [...points].reverse().find((x) => x.t <= t); return p ? v / p.v - 1 : null; };
      const y0 = points.find((p) => new Date(p.t).getUTCFullYear() === new Date(last.t).getUTCFullYear());
      const prev = points.at(-2)!;
      const hi = Math.max(...points.slice(-252).map((p) => p.v)), lo = Math.min(...points.slice(-252).map((p) => p.v));
      const f = (x: number | null) => (x == null ? "n/a" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`);
      if (code === "^TNX") { // yields: changes in basis points, not percent-of-a-percent
        const bp = (days: number) => { const t = last.t - days * 864e5; const q = [...points].reverse().find((x) => x.t <= t); return q ? `${v - q.v >= 0 ? "+" : ""}${Math.round((v - q.v) * 100)}bp` : "n/a"; };
        return `${label} (${code}): ${v.toFixed(2)}% on ${new Date(last.t).toISOString().slice(0, 10)}; 1d ${bp(1)}, 1w ${bp(7)}, 1m ${bp(30)}, 1y ${bp(365)}; 52w range ${lo.toFixed(2)}–${hi.toFixed(2)}%`;
      }
      return `${label} (${code}): last ${v.toFixed(2)} on ${new Date(last.t).toISOString().slice(0, 10)}; 1d ${f(v / prev.v - 1)}, 1w ${f(back(7))}, 1m ${f(back(30))}, YTD ${f(y0 ? v / y0.v - 1 : null)}, 1y ${f(back(365))}; ${((v / hi - 1) * 100).toFixed(1)}% from 52w high, ${((v / lo - 1) * 100).toFixed(1)}% above 52w low`;
    } catch { return null; }
  }));
  return rows.filter(Boolean).join("\n");
}
