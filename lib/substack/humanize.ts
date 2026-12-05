// AI-tell linter for Substack Notes. Pure functions, used live in the editor and server-side to send
// flagged drafts back for one rewrite. Rules come from published analyses of LLM prose (Washington Post /
// Graphite / Decrypt / PCWorld, 2026) plus Substack-specific habits; structure is weighted above word lists
// because a single word is weak evidence on its own.

export interface Flag { rule: string; hint: string; match: string; weight: number }
export interface Lint { score: number; flags: Flag[]; chars: number; bucket: Bucket }
export interface Bucket { id: string; label: string; breakout: number; tone: "good" | "ok" | "weak" }

interface Rule { id: string; re: RegExp; hint: string; weight: number }

const RULES: Rule[] = [
  { id: "not-x-but-y", weight: 3, hint: "“Not X, but Y” / “It’s not X, it’s Y” hinge is the most-cited AI tell. State Y directly.",
    re: /\b(?:it'?s|this is|that'?s|isn'?t|wasn'?t|is|was)\s+not\s+(?:just\s+|only\s+|about\s+)?[^.,;!?\n]{1,40}[,;—–-]+\s*(?:it'?s|but|this is|that'?s)\b|\bnot just\b[^.\n]{1,50}\bbut\b|\bnot only\b[^.\n]{1,60}\bbut also\b/gi },
  { id: "this-matters", weight: 3, hint: "“This matters / Here’s why it matters” appears ~100× more in AI text. Show why instead.",
    re: /\b(?:this|that|it|here'?s why (?:this|it))\s+matters\b|\bwhy (?:this|it) matters\b/gi },
  { id: "throat-clearing", weight: 2, hint: "Impersonal opener. Make the claim.",
    re: /\b(?:it'?s worth noting|it'?s important to (?:note|remember|understand)|it'?s clear that|it'?s understandable that|needless to say|interestingly(?:,| enough)|notably,|importantly,)\b/gi },
  { id: "summary-closer", weight: 2, hint: "Tidy summarising closer. End on the fact, the number, or a question.",
    re: /(?:^|\n|\.\s)(?:ultimately|in conclusion|in summary|at the end of the day|the bottom line(?: is)?|all in all|the takeaway(?: here)?(?: is)?)\b/gi },
  { id: "ai-vocab", weight: 1.5, hint: "Generic ‘AI vocabulary’. Use the concrete word.",
    re: /\b(?:delve|delving|tapestry|landscape|realm|ecosystem|leverage[sd]?|navigat(?:e|ing) the|unlock(?:s|ing)?|unleash|game[- ]changer|paradigm|testament to|underscores?|showcases?|pivotal|multifaceted|nuanced|robust|seamless(?:ly)?|elevate|foster|holistic|synergy|in today'?s (?:fast-paced|ever-changing|world)|ever-evolving|crucial|vital role|harness)\b/gi },
  { id: "hype", weight: 1.5, hint: "Hype adjective. Finance readers trust numbers, not adjectives.",
    re: /\b(?:mind[- ]blowing|insane(?:ly)?|jaw[- ]dropping|staggering|revolutionary|groundbreaking|massive(?:ly)? important|you won'?t believe|absolutely)\b/gi },
  { id: "rhetorical-setup", weight: 2, hint: "Fake-suspense setup (“The result? …”, “Here’s the thing:”). Just say it.",
    re: /\b(?:here'?s the (?:thing|kicker|catch|twist)|the result\?|the answer\?|the catch\?|spoiler:|let that sink in|read that again|plot twist)\b/gi },
  { id: "engagement-bait", weight: 2, hint: "Generic CTA. Notes that end with ‘follow for more’ underperform; ask a real question or stop.",
    re: /\b(?:follow (?:me )?for more|smash that|drop a comment|let me know in the comments|like and restack)\b|(?:^|\s)(?:agree|thoughts|what do you think)\?\s*$/gim },
  { id: "em-dash", weight: 0.75, hint: "Em dash. Fine once; several in a short note reads machine-made.", re: /—/g },
  { id: "emoji-bullets", weight: 1.5, hint: "Emoji bullet lists (🚀 ✅ 👉) read like generated LinkedIn posts.", re: /(?:^|\n)\s*(?:🚀|✅|👉|💡|🔥|📈|📉|⚡|🎯|✨)/g },
  { id: "hashtags", weight: 1.5, hint: "Hashtags don’t work on Substack and signal cross-posted boilerplate.", re: /(?:^|\s)#[A-Za-z]\w+/g },
  { id: "colon-reveal", weight: 1, hint: "Bold-label + colon structure (“Key insight: …”) reads templated.",
    re: /(?:^|\n)\s*(?:\*\*)?(?:key (?:insight|takeaway)|takeaway|lesson|bottom line|tl;?dr|the truth)(?:\*\*)?\s*:/gi },
];

// Three-item lists in a row (“faster, cheaper, and better”) — the rule-of-three cadence. Weak alone.
const TRICOLON = /\b\w+(?:\s\w+)?,\s\w+(?:\s\w+)?,?\s(?:and|or)\s\w+/g;

export const BUCKETS: { max: number; b: Bucket }[] = [
  // Eden, 473,405 Notes / 3,000+ creators, 2026: share of notes beating 2× the author's own median likes.
  { max: 99, b: { id: "micro", label: "Under 100 chars", breakout: 24.2, tone: "good" } },
  { max: 279, b: { id: "short", label: "100–279 chars", breakout: 19.2, tone: "ok" } },
  { max: 599, b: { id: "mid", label: "280–599 chars", breakout: 17.3, tone: "ok" } },
  { max: 1199, b: { id: "dead", label: "600–1,199 chars (dead zone)", breakout: 14.1, tone: "weak" } },
  { max: Infinity, b: { id: "long", label: "1,200+ chars", breakout: 22.3, tone: "good" } },
];
export const bucketFor = (chars: number) => BUCKETS.find((x) => chars <= x.max)!.b;

function sentenceStats(text: string) {
  const s = text.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter((x) => x.split(/\s+/).length >= 3);
  const lens = s.map((x) => x.split(/\s+/).length);
  if (lens.length < 4) return null;
  const m = lens.reduce((a, b) => a + b, 0) / lens.length;
  const sd = Math.sqrt(lens.reduce((a, b) => a + (b - m) ** 2, 0) / lens.length);
  return { cv: sd / m, n: lens.length };
}

export function lint(text: string): Lint {
  const flags: Flag[] = [];
  for (const r of RULES) {
    const hits = [...text.matchAll(r.re)].map((m) => m[0].trim()).filter(Boolean);
    if (!hits.length) continue;
    if (r.id === "em-dash" && hits.length < 2) continue;
    flags.push({ rule: r.id, hint: r.hint, match: hits.slice(0, 3).join(" · "), weight: r.weight * Math.min(hits.length, 3) });
  }
  const tri = [...text.matchAll(TRICOLON)];
  if (tri.length >= 2) flags.push({ rule: "tricolon", hint: "Repeated rule-of-three lists. Break the rhythm: two items, or four, or one.", match: tri.slice(0, 2).map((m) => m[0]).join(" · "), weight: 1.5 });
  const st = sentenceStats(text);
  if (st && st.cv < 0.28) flags.push({ rule: "flat-rhythm", hint: "Sentences are all about the same length. Humans vary: a 4-word line next to a 25-word one.", match: `${st.n} sentences, low variation`, weight: 2 });
  const lines = text.split("\n").filter((l) => l.trim());
  if (lines.length >= 5 && lines.every((l) => l.trim().split(/\s+/).length <= 12)) flags.push({ rule: "broetry", hint: "Every line is a one-liner (‘broetry’). Mix in a real paragraph.", match: `${lines.length} short lines`, weight: 1 });
  const weight = flags.reduce((a, f) => a + f.weight, 0);
  const chars = text.trim().length;
  return { score: Math.max(0, Math.round(100 - weight * 7)), flags: flags.sort((a, b) => b.weight - a.weight), chars, bucket: bucketFor(chars) };
}

export const lintSummary = (l: Lint) => l.flags.map((f) => `- ${f.rule}: “${f.match}” → ${f.hint}`).join("\n");
