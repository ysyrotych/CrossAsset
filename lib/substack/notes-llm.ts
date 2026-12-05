// Notes Generator brain. Sonnet writes (voice matters), Haiku does the cheap structured passes.
// Every number in a Note must come from a supplied source (live market facts, an uploaded document, the
// writer's own articles); the prompt forbids invented figures and the UI shows which source a Note drew on.

import { z } from "zod";
import { PLANNER_MODEL, WRITER_MODEL, structured, type Usage } from "@/lib/graphs/llm";
import { FORMATS } from "./formats";
import { lint, lintSummary } from "./humanize";

// ── Shared types (the client imports these with `import type`) ───────────────

export interface Voice {
  summary: string; traits: string[]; signatureMoves: string[]; phrases: string[]; neverSay: string[]; rhythm: string; formatting: string;
  strengths: string[]; gaps: string[];
  positioning: { oneLiner: string; audience: string; whyFollow: string; bioOptions: string[]; pubTaglines: string[] };
  audit: { item: string; verdict: "good" | "fix"; advice: string }[];
}
export interface Ctx {
  name: string; handle: string; bio: string; positioning: string; audience: string; linkedin: string; goal: string;
  pillars: string; avoid: string; upcoming: string; voice: Voice | null; peerPlaybook: string;
  articles: { title: string; url: string; date: string; text: string }[];
  notes: { body: string; likes: number; restacks: number; replies: number; date: string }[];
  kept: string[]; rejected: string[];
  stats: string;
}
export interface GenNote { id: string; format: string; text: string; why: string; slot: string; chart: string; source: string; series: string }

export { FORMATS };

// ── Prompt pieces ─────────────────────────────────────────────────────────────

const ANTI_AI = `NEVER SOUND LIKE AI. Substack runs AI-text detection on Notes and readers punish it. Hard rules:
- No “not X, but Y” / “it’s not X, it’s Y” / “not just X, but Y” hinges. No “this matters”, “here’s why it matters”, “here’s the thing”, “the result?”, “let that sink in”.
- No throat-clearing (“It’s worth noting”, “Interestingly,”, “It’s important to”), no tidy closers (“Ultimately”, “The bottom line”, “In summary”).
- Banned words: delve, landscape, realm, ecosystem, leverage, navigate, unlock, game-changer, paradigm, testament, underscore, showcase, pivotal, robust, seamless, crucial, foster, harness, insane, mind-blowing, staggering.
- At most one em dash per note; prefer commas, full stops, parentheses. No emoji bullets, no hashtags, no “Follow for more”, no “Thoughts?”.
- Avoid rule-of-three lists; vary sentence length hard (a 3-word sentence next to a 25-word one). Not every line a one-liner.
- Concrete beats clever: tickers, dates, percentages, company names. Hedge the way an honest analyst does (“in my sample”, “these windows overlap”), not the way a chatbot does.
- Write like a smart 20-something finance student texting a friend who also reads the FT. Plain verbs. Contractions. Lowercase-casual is fine when it fits.`;

const FACTS_RULE = `NUMBERS: every figure must come from the SOURCES below (live market facts, the uploaded document, the writer’s articles, the writer’s notes). Never invent or ‘round from memory’ a statistic, price, date, quote or event. If a format needs a number you don’t have, pick a different angle. Record in "source" exactly where the numbers came from (e.g. "Live market: VIX, S&P 500" or "Article: Why Have US Stocks Beaten Europe" or "Upload p.4") or "None (opinion)".`;

const GROWTH = `WHAT GROWS A SUBSTACK THROUGH NOTES (2026 evidence):
- Eden’s 473k-note study: breakout rate by length: <100 chars 24.2%, 100–279 19.2%, 280–599 17.3%, 600–1,199 14.1% (dead zone), 1,200+ 22.3%. So write either very short or properly long; avoid the 600–1,199 middle.
- Specific, educational notes convert to subscribers; generic motivation gets likes but no subs (a 30-like specific note beat a 200-like motivational one on subs).
- Line 1 is the hook: specific, usually a number or a named company. Lines 2–5 carry substance. Last line: a takeaway, a real question, or simply stop.
- Most notes should stand alone; point at an article only when the note clearly extends it. Never “New post! [link]”.
- Running series (like “Guess the Stock #N”) build habit; charts with one clear message get restacked.
- Quiet hours have a small edge for accounts under 10k followers (early morning US ET, weekends).`;

function ctxBlock(c: Ctx, opts: { articles?: number; notes?: number } = {}) {
  const top = [...c.notes].sort((a, b) => b.likes + 3 * b.restacks + 2 * b.replies - (a.likes + 3 * a.restacks + 2 * a.replies)).slice(0, opts.notes ?? 14);
  const v = c.voice;
  return [
    `WRITER: ${c.name} (@${c.handle}). Substack bio: “${c.bio}”.`,
    c.positioning && `POSITIONING: ${c.positioning}`,
    c.audience && `TARGET READER: ${c.audience}`,
    c.goal && `GOAL: ${c.goal}`,
    c.stats && `CURRENT STATS: ${c.stats}`,
    c.pillars && `CONTENT PILLARS: ${c.pillars}`,
    c.upcoming && `UPCOMING ARTICLE / CURRENT PROJECT: ${c.upcoming}`,
    c.avoid && `AVOID: ${c.avoid}`,
    c.linkedin && `LINKEDIN / BACKGROUND (use for credibility details, never fabricate beyond it):\n${c.linkedin.slice(0, 5000)}`,
    v && `VOICE FINGERPRINT: ${v.summary}\nTraits: ${v.traits.join("; ")}\nSignature moves: ${v.signatureMoves.join("; ")}\nPhrases they actually use: ${v.phrases.join(" | ")}\nRhythm: ${v.rhythm}\nFormatting: ${v.formatting}\nThey would never say: ${v.neverSay.join(" | ")}`,
    c.peerPlaybook && `WHAT’S WORKING FOR SIMILAR FINANCE CREATORS:\n${c.peerPlaybook}`,
    top.length && `THEIR NOTES (best first; imitate rhythm and diction, not content):\n${top.map((n) => `[${n.likes}♥ ${n.restacks}↻ ${n.replies}💬 ${n.date.slice(0, 10)}] ${n.body.slice(0, 700)}`).join("\n---\n")}`,
    c.kept.length && `NOTES THEY APPROVED OR EDITED (strongest voice signal; the final wording is theirs):\n${c.kept.slice(-12).join("\n---\n")}`,
    c.rejected.length && `NOTES THEY REJECTED (don’t write like this):\n${c.rejected.slice(-8).join("\n---\n")}`,
    c.articles.length && `THEIR ARTICLES:\n${c.articles.slice(0, opts.articles ?? 6).map((a) => `## ${a.title} (${a.date.slice(0, 10)}) ${a.url}\n${a.text.slice(0, 9000)}`).join("\n\n")}`,
  ].filter(Boolean).join("\n\n");
}

// ── Voice + positioning ───────────────────────────────────────────────────────

const VoiceZ = z.object({
  summary: z.string().describe("2–3 sentences: how this person writes, concretely"),
  traits: z.array(z.string()).describe("6–10 specific stylistic traits with examples from their text"),
  signatureMoves: z.array(z.string()).describe("Recurring structural moves (e.g. ‘opens with a personal research question that widens into a market question’)"),
  phrases: z.array(z.string()).describe("8–15 verbatim phrases/openers they actually use"),
  neverSay: z.array(z.string()).describe("Words/constructions that would be off-voice for them"),
  rhythm: z.string(), formatting: z.string(),
  strengths: z.array(z.string()).describe("What differentiates them as a finance writer"),
  gaps: z.array(z.string()).describe("Honest growth gaps (e.g. bio too generic, no series, posting cadence)"),
  positioning: z.object({
    oneLiner: z.string().describe("Sharp positioning statement in the reader’s words"),
    audience: z.string(), whyFollow: z.string(),
    bioOptions: z.array(z.string()).describe("3 Substack bio rewrites, ≤ 120 chars, specific promise, no buzzwords"),
    pubTaglines: z.array(z.string()).describe("3 publication tagline/hero-text options"),
  }),
  audit: z.array(z.object({ item: z.string(), verdict: z.enum(["good", "fix"]), advice: z.string() })).describe("Profile & publication audit: bio, publication name, hero text, cadence, series, welcome/about, recommendations, cross-promotion with LinkedIn"),
});

export async function buildVoice(c: Ctx) {
  const { data, usage } = await structured(WRITER_MODEL,
    `You are a top Substack growth strategist and a forensic style analyst. Study the writer’s real articles and Notes and produce a precise voice fingerprint plus positioning advice for growing a finance Substack. Quote their real phrases. Be blunt about gaps.\n\n${GROWTH}`,
    ctxBlock(c, { articles: 8, notes: 40 }), VoiceZ, "medium", 6000);
  return { voice: data as Voice, usage };
}

// ── Note generation ───────────────────────────────────────────────────────────

const NotesZ = z.object({
  notes: z.array(z.object({
    format: z.string().describe("one of the FORMAT ids"),
    text: z.string().describe("The Note exactly as it would be posted. Plain text, line breaks allowed."),
    why: z.string().describe("≤ 20 words: why this should perform"),
    slot: z.string().describe("Suggested posting time in ET, e.g. ‘Mon 7:30am ET’"),
    chart: z.string().describe("If the note should carry a chart: a one-sentence idea for AI Chart Studio naming exact series/tickers and range. Else empty string."),
    source: z.string(),
    series: z.string().describe("Series name if part of a running series (e.g. ‘Guess the Stock #13’), else empty"),
  })),
});

export type GenMode = "daily" | "document" | "article" | "custom";

export async function generate(c: Ctx, mode: GenMode, o: { count: number; formats: string[]; facts?: string; doc?: string; docName?: string; brief?: string; today: string }) {
  const fmts = (o.formats.length ? FORMATS.filter((f) => o.formats.includes(f.id)) : FORMATS).map((f) => `- ${f.id}: ${f.label}. ${f.hint}`).join("\n");
  const guessN = Math.max(0, ...c.notes.map((n) => Number(n.body.match(/Guess the Stock #(\d+)/i)?.[1] ?? 0)), ...c.kept.map((n) => Number(n.match(/Guess the Stock #(\d+)/i)?.[1] ?? 0)));
  const task = {
    daily: `Write today’s batch of ${o.count} Notes (${o.today}). Mix formats so the day has range: at least one data point from live market facts, one micro, one that draws on their articles or current project, and at most one question. Spread slots across the day (quiet-hours edge early morning). If you use Guess the Stock, the next number is #${guessN + 1}.`,
    document: `Extract ${o.count} Notes from the uploaded document “${o.docName ?? "document"}”. Find its sharpest claims, most surprising numbers, and one-paragraph stories. Each Note must stand alone and cite where in the document it came from in "source". Write them in the writer’s voice, as if they read it and are telling followers what stuck.`,
    article: `Turn the writer’s article(s) into ${o.count} Notes that each stand alone (sharpest claim, counterintuitive stat, the personal opening, a chart worth sharing, a caveat most people miss). One of them may point at the article.`,
    custom: `Write ${o.count} Notes for this brief: ${o.brief}`,
  }[mode];
  const sources = [
    o.facts && `LIVE MARKET FACTS (Yahoo Finance daily closes, computed today):\n${o.facts}`,
    o.doc && `UPLOADED DOCUMENT “${o.docName}”:\n${o.doc.slice(0, 120_000)}`,
    o.brief && mode !== "custom" && `EXTRA BRIEF FROM THE WRITER: ${o.brief}`,
  ].filter(Boolean).join("\n\n");
  const system = `You ghost-write Substack Notes for one specific finance writer and your only job is that nobody can tell. Match their voice fingerprint and their real Notes. Every note should make a finance-curious reader think “who is this, what else have they written?”.\n\n${ANTI_AI}\n\n${FACTS_RULE}\n\n${GROWTH}\n\nFORMATS:\n${fmts}`;
  const { data, usage } = await structured(WRITER_MODEL, system, `${ctxBlock(c, { articles: mode === "document" ? 2 : 6 })}\n\n=== SOURCES ===\n${sources || "(none beyond the writer’s own articles and notes)"}\n\n=== TASK ===\n${task}`, NotesZ, "medium", 12000);
  const usages: Usage[] = [usage];
  let out = data.notes.map((n, i): GenNote => ({ ...n, id: `${Date.now().toString(36)}-${i}` }));

  // One self-correction pass for anything the linter flags.
  const bad = out.map((n, i) => ({ i, l: lint(n.text) })).filter((x) => x.l.score < 82);
  if (bad.length) {
    const fixed = await structured(PLANNER_MODEL,
      `You fix AI tells in short social posts while keeping the meaning, facts, numbers and the writer’s voice. Change as little as possible.\n\n${ANTI_AI}`,
      `${c.voice ? `Voice: ${c.voice.summary}\n\n` : ""}${bad.map((b) => `### ${b.i}\n${out[b.i].text}\nFLAGS:\n${lintSummary(b.l)}`).join("\n\n")}`,
      z.object({ fixes: z.array(z.object({ index: z.number().int(), text: z.string() })) }), "low", 6000);
    usages.push(fixed.usage);
    out = out.map((n, i) => { const f = fixed.data.fixes.find((x) => x.index === i); return f && lint(f.text).score >= lint(n.text).score ? { ...n, text: f.text } : n; });
  }
  return { notes: out, usage: usages };
}

export async function humanize(c: Ctx, text: string, instruction: string) {
  const l = lint(text);
  const { data, usage } = await structured(WRITER_MODEL,
    `Rewrite one Substack Note so it reads unmistakably like this writer and not like AI. Keep every fact and number. ${instruction ? "Apply the writer’s instruction." : ""}\n\n${ANTI_AI}`,
    `${ctxBlock(c, { articles: 0, notes: 10 })}\n\nNOTE:\n${text}\n\n${l.flags.length ? `LINTER FLAGS:\n${lintSummary(l)}\n\n` : ""}${instruction ? `WRITER’S INSTRUCTION: ${instruction}` : ""}`,
    z.object({ text: z.string() }), "low", 3000);
  return { text: data.text, usage: [usage] };
}

// ── Peers ─────────────────────────────────────────────────────────────────────

export interface PeerInput { name: string; handle: string; bio: string; followers: number | null; subscribers: number | null; notes: { body: string; likes: number; restacks: number; replies: number; date: string }[] }

const PlaybookZ = z.object({
  playbook: z.string().describe("Compact, specific playbook (8–14 bullets) of what is measurably working for these creators, with example structures, written for prompt injection"),
  formats: z.array(z.object({ name: z.string(), structure: z.string(), example: z.string().describe("Paraphrased structure, never copied text"), evidence: z.string() })),
  hooks: z.array(z.string()).describe("Hook patterns as templates, e.g. ‘[Company] made $X in [year]. Today it makes $Y.’"),
  whitespace: z.array(z.string()).describe("Angles none of them own that this student writer could"),
  perCreator: z.array(z.object({ handle: z.string(), whatWorks: z.string(), cadence: z.string() })),
});

export async function learnPeers(c: Ctx, peers: PeerInput[]) {
  const block = peers.map((p) => {
    const top = [...p.notes].sort((a, b) => b.likes - a.likes);
    const med = top.length ? top[Math.floor(top.length / 2)].likes : 0;
    return `### @${p.handle}: ${p.name} (${p.subscribers ?? "?"} subs, ${p.followers ?? "?"} followers). ${p.bio}\nMedian likes ${med}; ${p.notes.length} recent notes.\n${top.slice(0, 12).map((n) => `[${n.likes}♥ ${n.restacks}↻ ${n.replies}💬 ${n.date.slice(0, 10)}] ${n.body.slice(0, 500)}`).join("\n---\n")}`;
  }).join("\n\n");
  const { data, usage } = await structured(WRITER_MODEL,
    `You reverse-engineer what makes Substack Notes perform for finance/markets creators. Compare each creator’s top notes against their own median. Extract transferable patterns (structures, hooks, lengths, use of charts, series, timing), never wording. Then say what whitespace the target writer could own.\n\n${GROWTH}`,
    `TARGET WRITER:\n${ctxBlock(c, { articles: 0, notes: 8 })}\n\nPEERS:\n${block}`, PlaybookZ, "medium", 8000);
  return { ...data, usage: [usage] };
}

export async function replies(c: Ctx, items: { handle: string; body: string; url: string }[]) {
  const { data, usage } = await structured(WRITER_MODEL,
    `Draft thoughtful replies from the writer to other creators’ Notes. Replies are the cheapest distribution on Substack: they put the writer in front of that creator’s audience. Each reply adds something: a number from the writer’s own work, a sharp follow-up question, a respectful counterpoint, or a related observation. 1–3 sentences. Never flattery-only (“Great post!”), never self-promotion, never links.\n\n${ANTI_AI}`,
    `${ctxBlock(c, { articles: 3, notes: 6 })}\n\nNOTES TO REPLY TO:\n${items.map((x, i) => `### ${i} @${x.handle}\n${x.body.slice(0, 1200)}`).join("\n\n")}`,
    z.object({ replies: z.array(z.object({ index: z.number().int(), reply: z.string(), angle: z.string().describe("≤ 8 words") })) }), "low", 5000);
  return { replies: data.replies, usage: [usage] };
}

// ── Strategy & ideas ──────────────────────────────────────────────────────────

const StrategyZ = z.object({
  diagnosis: z.string().describe("Blunt 3–5 sentence read of where the account is and the main bottleneck"),
  northStar: z.string().describe("The positioning they should own in finance Substack"),
  targets: z.array(z.object({ week: z.number().int(), date: z.string().describe("YYYY-MM-DD"), subscribers: z.number().int(), followers: z.number().int(), milestone: z.string() })).describe("Weeks 1–13 trajectory, realistic but ambitious"),
  phases: z.array(z.object({ name: z.string(), weeks: z.string(), focus: z.string(), actions: z.array(z.string()), kpis: z.array(z.string()) })).describe("3 phases over 90 days"),
  dailyRoutine: z.array(z.object({ time: z.string(), task: z.string(), minutes: z.number().int() })),
  weeklyCadence: z.array(z.object({ day: z.string(), notes: z.string(), other: z.string() })),
  series: z.array(z.object({ name: z.string(), cadence: z.string(), format: z.string(), why: z.string() })).describe("Recurring Note series to build habit (include their existing Guess the Stock if useful)"),
  articles: z.array(z.object({ title: z.string(), hook: z.string(), why: z.string(), data: z.string().describe("Data the analysis would use (series/tickers)"), week: z.number().int() })).describe("Next 6–8 articles in their research-diary style"),
  collaborations: z.array(z.string()).describe("Cross-promo plays: recommendations, guest posts, collabs, LinkedIn repurposing, campus/club angles"),
  stopDoing: z.array(z.string()), experiments: z.array(z.object({ hypothesis: z.string(), test: z.string(), metric: z.string() })),
});

export async function strategy(c: Ctx, analytics: string, today: string) {
  const { data, usage } = await structured(WRITER_MODEL,
    `You are the growth lead for a finance Substack aiming to become a recognised rising voice in finance within 90 days. Build an operating plan specific to this writer (their real background, voice, articles and numbers), not generic advice. Today is ${today}. Ground growth targets in what the evidence says is achievable for a disciplined new account doing 3–5 Notes/day plus daily replies, and say plainly what would have to go right.\n\n${GROWTH}`,
    `${ctxBlock(c, { articles: 6, notes: 20 })}\n\nANALYTICS:\n${analytics || "(none yet)"}`, StrategyZ, "high", 14000);
  return { ...data, usage: [usage] };
}

const IdeasZ = z.object({
  ideas: z.array(z.object({ kind: z.enum(["note", "article", "series", "chart", "thread"]), title: z.string(), angle: z.string(), why: z.string(), source: z.string(), chart: z.string().describe("AI Chart Studio prompt or empty") })),
});

export async function ideas(c: Ctx, facts: string, focus: string) {
  const { data, usage } = await structured(WRITER_MODEL,
    `Generate a bank of 16 content ideas for this finance writer: mostly Notes and charts that could go out this week, plus a few article and series ideas. Each must be specific (named companies/series), fit their curiosity-led research style, and be answerable with public market data. Use the live facts for timely hooks.\n\n${FACTS_RULE}\n\n${GROWTH}`,
    `${ctxBlock(c, { articles: 4, notes: 12 })}\n\nLIVE MARKET FACTS:\n${facts}\n\n${focus ? `FOCUS: ${focus}` : ""}`, IdeasZ, "medium", 8000);
  return { ideas: data.ideas, usage: [usage] };
}
