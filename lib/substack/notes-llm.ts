// Notes Generator brain. Sonnet writes (voice matters), Haiku does the cheap structured passes.
// Every number in a Note must come from a supplied source (live market facts, an uploaded document, the
// writer's own articles); the prompt forbids invented figures and the UI shows which source a Note drew on.

import { z } from "zod";
import { PLANNER_MODEL, WRITER_MODEL, structured, type Usage } from "@/lib/graphs/llm";
import { FREE_RULES, FreeSpecZ, resolveMarket } from "@/lib/graphs/freeform";
import type { FreeSpec } from "@/lib/graphs/freeform-types";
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
  stats: string; performance?: string;
}
export interface GenNote { id: string; format: string; topic: string; goal: "reach" | "convert" | "community" | "authority"; text: string; why: string; slot: string; chart: string; chartSpec: FreeSpec | null; link: string; source: string; series: string }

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
    c.performance && `WHAT HAS WORKED FOR THIS WRITER (their own posted notes, by format/goal/length; lean into winners):\n${c.performance}`,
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

// ── Note generation: planner → writer ────────────────────────────────────────

const ChartOutZ = FreeSpecZ.nullable().describe("A chart that shows EXACTLY what the note says, built only from numbers in the brief’s facts (or market tickers for a real time series). null if the note shouldn’t carry a chart");
const NotesZ = z.object({
  notes: z.array(z.object({
    brief: z.number().int().describe("index of the brief this note fulfils (0 if no briefs)"),
    format: z.string().describe("one of the FORMAT ids"),
    topic: z.string().describe("2–5 word topic label, e.g. 'Copper record high'"),
    goal: z.enum(["reach", "convert", "community", "authority"]),
    text: z.string().describe("The Note exactly as it would be posted. Plain text, line breaks allowed. No URLs (links are attached separately)."),
    why: z.string().describe("≤ 20 words: why this should grow the account"),
    slot: z.string().describe("Suggested posting time in ET, e.g. ‘Mon 7:30am ET’"),
    chartSpec: ChartOutZ,
    chart: z.string().describe("If a deeper live-data chart would help (beyond chartSpec): one-sentence AI Chart Studio idea naming tickers and range. Else empty."),
    link: z.string().describe("URL to attach (one of the writer’s article URLs or the subscribe URL) when the goal is convert and it clearly extends the note; else empty"),
    source: z.string(),
    series: z.string().describe("Series name if part of a running series (e.g. ‘Guess the Stock #13’), else empty"),
  })),
});

const PlanZ = z.object({
  briefs: z.array(z.object({
    topic: z.string().describe("2–5 words, unique across briefs and absent from RECENT"),
    format: z.string(), goal: z.enum(["reach", "convert", "community", "authority"]),
    angle: z.string().describe("The specific, non-obvious point of the note in 1–2 sentences. Must be something a smart finance reader hasn’t seen 10 times today"),
    facts: z.string().describe("The exact data lines from the POOL this note will use (copy them), or ‘none’ for opinion/community"),
    length: z.enum(["micro", "short", "mid", "long"]).describe("micro <100 chars, short 100–279, mid 280–599, long 1,200+ (never 600–1,199)"),
    chart: z.enum(["none", "inline", "market"]).describe("inline = chart the numbers in facts; market = real price history of named tickers"),
    link: z.string().describe("article URL or subscribe URL for convert notes that clearly extend into it, else empty"),
    slot: z.string(),
  })),
  rationale: z.string().describe("One line: how this set differs from RECENT and what growth job each note does"),
});

export type GenMode = "daily" | "document" | "article" | "custom";
export interface Pool { movers: string; leaders: string; headlines: string; mystery: { answer: string; dossier: string } | null; concepts: string[]; anniversaries: string[] }

function recentBlock(recent: string[]) {
  return recent.length ? recent.slice(0, 60).map((r) => `- ${r.replace(/\s+/g, " ").slice(0, 150)}`).join("\n") : "(nothing yet)";
}

async function plan(c: Ctx, o: { count: number; formats: string[]; pool: Pool; recent: string[]; brief?: string; today: string; subscribeUrl: string }) {
  const fmts = (o.formats.length ? FORMATS.filter((f) => o.formats.includes(f.id)) : FORMATS).map((f) => `- ${f.id}: ${f.label}. ${f.hint}`).join("\n");
  const P = o.pool;
  const pool = [
    `UNUSUAL MOVES TODAY (σ = move vs the instrument’s own daily volatility):\n${P.movers}`,
    `YTD LEADERS / LAGGARDS:\n${P.leaders}`,
    P.headlines && `HEADLINES (last 4 days, Yahoo Finance; facts in headlines can be cited as “per <publisher>”):\n${P.headlines}`,
    P.mystery && `MYSTERY STOCK DOSSIER (for guess_stock; NEVER reveal the name in the note): answer = ${P.mystery.answer}\n${P.mystery.dossier}`,
    P.anniversaries.length && `MARKET ANNIVERSARIES THIS WEEK: ${P.anniversaries.join("; ")}`,
    `CONCEPTS NOT COVERED RECENTLY (for explainers; pair with a live example from the pool): ${P.concepts.join(" · ")}`,
    c.articles.length && `WRITER’S ARTICLES (for convert notes; link with these URLs): ${c.articles.map((a) => `“${a.title}” ${a.url}`).join(" | ")}`,
    `SUBSCRIBE URL: ${o.subscribeUrl}`,
  ].filter(Boolean).join("\n\n");
  const rules = `Plan ${o.count} notes for ${o.today}. DIVERSITY IS THE JOB:
- No two briefs share a primary instrument, company, sector, concept or headline. Nothing whose topic appears in RECENT (same ticker AND same idea = banned; a genuinely new angle on a ticker is allowed at most once a week).
- At most ONE brief built on today’s biggest price move, and at most TWO briefs in total built on daily price moves. The rest come from: headlines, the writer’s articles/current project, an explainer with a live example, YTD league tables, anniversaries, the mystery stock, community.
- Mix lengths: at least one micro and, if ${o.count} ≥ 5, one long. Never 600–1,199 chars.
- Mix goals: reach (shareable surprise, chart), authority (an explainer or analysis only someone with real training writes), convert (extends the writer’s article, attach its link), community (a genuine question or generosity). If ${o.count} ≥ 5 include all four.
- Prefer formats used least in RECENT. ${o.formats.length ? "Only use the allowed formats." : ""}
- Each angle must be specific and non-obvious: a comparison, a base rate, a ‘this happened N times before’, a mismatch between two markets, a number that reframes a headline. Ban generic market-recap angles (‘stocks fell today as…’).
- Use 2–3 inline charts across the set (league tables, comparisons, before/after) and at most one market chart.`;
  const { data, usage } = await structured(WRITER_MODEL,
    `You are the editor-in-chief of a fast-growing finance Substack. You choose what the writer posts today so that every note is fresh, specific and does a growth job. You never repeat what they already posted.\n\n${GROWTH}\n\nFORMATS:\n${fmts}`,
    `${ctxBlock(c, { articles: 0, notes: 8 })}\n\n=== RECENT NOTES (posted or drafted in the last 2 weeks; DO NOT REPEAT topics or angles) ===\n${recentBlock(o.recent)}\n\n=== POOL ===\n${pool}\n\n${o.brief ? `=== WRITER’S STEER FOR TODAY ===\n${o.brief}\n\n` : ""}=== RULES ===\n${rules}`,
    PlanZ, "medium", 6000);
  return { briefs: data.briefs.slice(0, o.count), rationale: data.rationale, usage };
}

export async function generate(c: Ctx, mode: GenMode, o: { count: number; formats: string[]; pool?: Pool; facts?: string; doc?: string; docName?: string; brief?: string; today: string; recent: string[]; subscribeUrl: string }) {
  const usages: Usage[] = [];
  let briefsText = "", rationale = "";
  if (mode === "daily" && o.pool) {
    const p = await plan(c, { ...o, pool: o.pool });
    usages.push(p.usage); rationale = p.rationale;
    briefsText = p.briefs.map((b, i) => `### Brief ${i}: ${b.topic} [${b.format} · ${b.goal} · ${b.length} · chart ${b.chart}${b.link ? ` · link ${b.link}` : ""} · ${b.slot}]\nAngle: ${b.angle}\nFacts to use: ${b.facts}`).join("\n\n");
  }
  const fmts = FORMATS.map((f) => `- ${f.id}: ${f.label}. ${f.hint}`).join("\n");
  const task = {
    daily: `Write one note per brief, in order. Follow each brief’s angle, length band, chart decision and link exactly. Use only the facts listed in that brief.${o.pool?.mystery ? ` For guess_stock, use the dossier clues and never name the company; add the answer only in "source" as “Answer: …”.` : ""}`,
    document: `Extract ${o.count} Notes from the uploaded document “${o.docName ?? "document"}”. Each note must cover a DIFFERENT claim, number or story from the document (no two on the same point), and stand alone. Cite the page/section in "source". Write in the writer’s voice, as if they read it and are telling followers what stuck. Chart the document’s numbers inline where a chart makes the point land.`,
    article: `Turn the writer’s article into ${o.count} Notes, each on a DIFFERENT element (the personal opening, the sharpest claim, a counterintuitive stat, a chart worth sharing, the caveat most people miss, the method). One or two may attach the article URL as link (convert goal). Chart the article’s own numbers inline where it helps.`,
    custom: `Write ${o.count} Notes for this brief, each taking a different angle: ${o.brief}`,
  }[mode];
  const sources = [
    briefsText && `BRIEFS:\n${briefsText}`,
    mode !== "daily" && o.facts && `LIVE MARKET FACTS:\n${o.facts}`,
    o.doc && `SOURCE DOCUMENT “${o.docName}”:\n${o.doc.slice(0, 120_000)}`,
    o.brief && mode !== "custom" && mode !== "daily" && `EXTRA STEER FROM THE WRITER: ${o.brief}`,
    `SUBSCRIBE URL: ${o.subscribeUrl}`,
  ].filter(Boolean).join("\n\n");
  const system = `You ghost-write Substack Notes for one specific finance writer and your only job is that nobody can tell. Match their voice fingerprint and their real Notes. Every note should make a finance-curious reader think “who is this, what else have they written?”.\n\n${ANTI_AI}\n\n${FACTS_RULE}\n\n${GROWTH}\n\nCHARTS: ${FREE_RULES} A note’s chart must show exactly the numbers the note talks about, with a title stating the takeaway. In Notes, charts are viewed ~475px wide: ≤ 8 categories, short labels.\n\nFORMATS:\n${fmts}`;
  const { data, usage } = await structured(WRITER_MODEL, system,
    `${ctxBlock(c, { articles: mode === "document" ? 2 : mode === "daily" ? 3 : 6 })}\n\n=== RECENT NOTES (don’t reuse their hooks or phrasing) ===\n${recentBlock(o.recent.slice(0, 25))}\n\n=== SOURCES ===\n${sources}\n\n=== TASK ===\n${task}`,
    NotesZ, "medium", 16000);
  usages.push(usage);
  let out = data.notes.map((n, i): GenNote => ({ ...n, id: `${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 6)}` }));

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
  // Real price history for market charts.
  out = await Promise.all(out.map(async (n) => (n.chartSpec?.market ? { ...n, chartSpec: await resolveMarket(n.chartSpec as FreeSpec).catch(() => null) } : n)));
  return { notes: out, usage: usages, rationale };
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

export interface ReplyItem { handle: string; body: string; url: string; kind?: "note" | "post"; title?: string; tier?: "rising" | "big"; followers?: number | null }
export async function replies(c: Ctx, items: ReplyItem[]) {
  const { data, usage } = await structured(WRITER_MODEL,
    `Draft replies from the writer to other creators’ Notes and articles. Replies are the cheapest distribution on Substack: they put the writer in front of that creator’s audience, and a good one earns profile clicks and follows. Each reply adds something: a number from the writer’s own work, a sharp follow-up question, a respectful counterpoint, or a related observation. Never flattery-only (“Great post!”), never self-promotion, never links, never “I wrote about this”.
- BIG creators (tens of thousands of followers): their audience reads the top replies. Write the reply a smart reader would like: one specific, slightly surprising point in 1–2 sentences. No questions aimed only at the creator.
- RISING creators (small accounts): these become peers and mutual restacks. Be warmer and more conversational, engage with their specific argument, and end with a genuine question they’d want to answer. 2–3 sentences.
- ARTICLE comments: reference something specific from the excerpt; the commenter has clearly read it.
Each reply must open differently from the others; no two may share a structure.\n\n${ANTI_AI}`,
    `${ctxBlock(c, { articles: 3, notes: 6 })}\n\nITEMS TO REPLY TO:\n${items.map((x, i) => `### ${i} @${x.handle} · ${x.tier === "big" ? "BIG" : x.tier === "rising" ? "RISING" : "PEER"} creator${x.followers ? ` (${x.followers.toLocaleString("en-US")} followers)` : ""} · ${x.kind === "post" ? `ARTICLE “${x.title ?? ""}”` : "NOTE"}\n${x.body.slice(0, 1200)}`).join("\n\n")}`,
    z.object({ replies: z.array(z.object({ index: z.number().int(), reply: z.string(), angle: z.string().describe("≤ 8 words") })) }), "low", 8000);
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
