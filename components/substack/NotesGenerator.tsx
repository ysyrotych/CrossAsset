"use client";

// Notes Generator: a Substack operating system for one finance writer. It syncs the live Substack (profile,
// every recent Note with engagement, full article text), builds a voice fingerprint, learns from peer creators,
// writes daily Notes from live market data / uploaded documents / the writer's own articles, lints every draft
// for AI tells, and tracks growth against a 90-day goal. Charts hand off to AI Chart Studio rather than being rebuilt.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BUCKETS, bucketFor, lint } from "@/lib/substack/humanize";
import type { Ctx, GenNote, Voice } from "@/lib/substack/notes-llm";
import { FORMATS } from "@/lib/substack/formats";
import FreeChart from "@/components/graphs/FreeChart";
import { copyPNG, exportPNG } from "@/lib/graphs/exporters";
import type { FreeSpec } from "@/lib/graphs/freeform-types";
import type { Brand } from "@/components/substack/figures";
import { STUDIO_FIGS, StudioFigure } from "@/components/substack/SubstackStudio";
import { LAUNCHES } from "@/lib/substack/launch";

// ── Types & storage ──────────────────────────────────────────────────────────

interface Usage { model: string; input: number; output: number; usd: number }
interface Profile { id: number; handle: string; name: string; bio: string; photo: string; subscribers: number | null; subscriberText: string; followers: number | null; publication: { name: string; subdomain: string; url: string; heroText: string } | null }
interface SNote { id: string; date: string; body: string; likes: number; restacks: number; replies: number; hasImage: boolean; url: string }
interface SPost { id: number; date: string; title: string; subtitle: string; url: string; words: number; likes: number; comments: number; restacks: number; text: string }
interface Sync { at: string; profile: Profile; notes: SNote[]; posts: SPost[] }
interface Peer { handle: string; name: string; bio: string; photo: string; followers: number | null; subscribers: number | null; notes: SNote[]; at: string }
interface Playbook { playbook: string; formats: { name: string; structure: string; example: string; evidence: string }[]; hooks: string[]; whitespace: string[]; perCreator: { handle: string; whatWorks: string; cadence: string }[]; at: string }
interface Draft extends GenNote { status: "draft" | "queued" | "posted"; origin: string; created: string; day?: string; studioFig?: string; postedUrl?: string; metrics?: { likes: number; restacks: number; replies: number } }
interface Strategy {
  diagnosis: string; northStar: string; at: string;
  targets: { week: number; date: string; subscribers: number; followers: number; milestone: string }[];
  phases: { name: string; weeks: string; focus: string; actions: string[]; kpis: string[] }[];
  dailyRoutine: { time: string; task: string; minutes: number }[]; weeklyCadence: { day: string; notes: string; other: string }[];
  series: { name: string; cadence: string; format: string; why: string }[];
  articles: { title: string; hook: string; why: string; data: string; week: number }[];
  collaborations: string[]; stopDoing: string[]; experiments: { hypothesis: string; test: string; metric: string }[];
}
interface Idea { kind: string; title: string; angle: string; why: string; source: string; chart: string }
interface Fields { handle: string; positioning: string; audience: string; linkedin: string; goalSubs: number; goalDate: string; pillars: string; avoid: string; upcoming: string; extraTickers: string; dailyCount: number; autoDaily: boolean }

const DEFAULT_FIELDS: Fields = {
  handle: "yuliansyrotych",
  positioning: "A Mathematical Economics & Finance student who answers real market questions with real data: starts from one company or chart, follows the numbers, shows the work and the caveats.",
  audience: "Finance-curious students, early-career analysts and retail investors who want sell-side-quality analysis explained plainly.",
  linkedin: "",
  goalSubs: 2000, goalDate: "2027-03-04",
  pillars: "Cross-asset & equity markets (US vs Europe, Mag 7, valuations) · AI infrastructure economics (GPUs, neoclouds, depreciation) · Portfolio risk explained (correlation, beta, Sharpe, VaR) · Guess the Stock series · Learning finance in public",
  avoid: "Price targets or buy/sell calls, crypto shilling, political takes, motivational fluff.",
  upcoming: "Next article: diversification and correlation: why owning five tech stocks is one bet, long-short risk, beta, risk contributions, Sharpe vs Sortino, VaR vs Expected Shortfall (figures already built in Substack Studio).",
  extraTickers: "", dailyCount: 6, autoDaily: false,
};

function useStore<T>(key: string, init: T): [T, (v: T | ((p: T) => T)) => void, boolean] {
  const [v, setV] = useState<T>(init);
  const [ready, setReady] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { try { const s = localStorage.getItem(key); if (s) setV(JSON.parse(s)); } catch { /* ignore */ } setReady(true); }, [key]);
  const set = useCallback((nv: T | ((p: T) => T)) => setV((p) => {
    const next = typeof nv === "function" ? (nv as (p: T) => T)(p) : nv;
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* quota */ }
    return next;
  }), [key]);
  return [v, set, ready];
}

async function api<T>(body: Record<string, unknown>): Promise<T> {
  const r = await fetch("/api/notes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j as T;
}

const dayKey = (d = new Date()) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const fmtN = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("en-US"));
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

// ── Style ────────────────────────────────────────────────────────────────────

const card = "bg-white border border-[#e5e7eb] rounded-xl";
const lbl = "text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6b7280]";
const btn = "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 h-8 text-[13px] font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed";
const btnPrimary = `${btn} bg-[#0c1b38] text-white hover:bg-[#1a2d55]`;
const btnGhost = `${btn} border border-[#e5e7eb] bg-white text-[#0c1b38] hover:bg-[#f3f4f6]`;
const btnTiny = "rounded-md border border-[#e5e7eb] bg-white px-2 py-0.5 text-[11.5px] text-[#0c1b38] hover:bg-[#f3f4f6] disabled:opacity-40";
const inp = "w-full rounded-lg border border-[#e5e7eb] px-2.5 py-1.5 text-[13px] outline-none focus:border-[#2f6fde]";
const NAVY = "#0c1b38", BLUE = "#2f6fde", GREY = "#9aa3af";

function Spinner({ text }: { text: string }) {
  return <div className="flex items-center gap-2 text-[12.5px] text-[#6b7280]"><span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#d1d5db] border-t-[#0c1b38]" />{text}</div>;
}
function Err({ msg, onClose }: { msg: string; onClose: () => void }) {
  return <div className="flex items-start justify-between gap-3 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[12.5px] text-[#991b1b]"><span>{msg}</span><button onClick={onClose}>×</button></div>;
}
function Kpi({ k, v, sub, tone }: { k: string; v: string; sub?: string; tone?: "up" | "down" }) {
  return (
    <div className={`${card} px-4 py-3`}>
      <div className={lbl}>{k}</div>
      <div className="mt-1 text-[22px] font-semibold tabular-nums text-[#0c1b38]">{v}</div>
      {sub && <div className={`mt-0.5 text-[11.5px] ${tone === "up" ? "text-[#15803d]" : tone === "down" ? "text-[#b45309]" : "text-[#6b7280]"}`}>{sub}</div>}
    </div>
  );
}
function Section({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className={`${card} p-5`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="text-[15px] font-semibold text-[#0c1b38]">{title}</h3>{right}</div>
      {children}
    </section>
  );
}
function Chips({ options, value, onChange }: { options: { id: string; label: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o.id);
        return <button key={o.id} onClick={() => onChange(on ? value.filter((x) => x !== o.id) : [...value, o.id])}
          className={`rounded-full border px-2.5 py-0.5 text-[11.5px] ${on ? "border-[#0c1b38] bg-[#0c1b38] text-white" : "border-[#e5e7eb] bg-white text-[#374151] hover:bg-[#f3f4f6]"}`}>{o.label}</button>;
      })}
    </div>
  );
}

// ── Note card ────────────────────────────────────────────────────────────────

const GOAL: Record<string, { label: string; cls: string; tip: string }> = {
  reach: { label: "Reach", cls: "bg-[#eef2ff] text-[#1e3a8a]", tip: "Shareable surprise: built for restacks and new eyes" },
  authority: { label: "Authority", cls: "bg-[#f1f5f9] text-[#0f172a]", tip: "Shows real training: makes people trust you" },
  convert: { label: "Convert", cls: "bg-[#ecfdf5] text-[#065f46]", tip: "Extends an article: turns readers into subscribers" },
  community: { label: "Community", cls: "bg-[#fff7ed] text-[#9a3412]", tip: "Invites replies: comments weigh more than likes" },
};

function NoteCard({ n, me, brand, links, onChange, onHumanize, onChart, onRemove, onChartify, busy, charting }: {
  n: Draft; me: { name: string; handle: string; photo: string }; brand: Brand; links: { label: string; url: string }[];
  onChange: (d: Draft, kept?: boolean) => void; onHumanize: (instruction: string) => void; onChart: (x: string | { spec?: FreeSpec; text?: string }) => void;
  onRemove: (reject: boolean) => void; onChartify: () => void; busy: boolean; charting: boolean;
}) {
  const l = useMemo(() => lint(n.text), [n.text]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [instr, setInstr] = useState("");
  const [step, setStep] = useState<"idle" | "text" | "chart">("idle");
  const chartRef = useRef<HTMLDivElement>(null);
  const fmt = FORMATS.find((f) => f.id === n.format)?.label ?? n.format;
  const g = GOAL[n.goal] ?? GOAL.reach;
  const scoreTone = l.score >= 85 ? "bg-[#ecfdf5] text-[#047857]" : l.score >= 65 ? "bg-[#fffbeb] text-[#b45309]" : "bg-[#fef2f2] text-[#b91c1c]";
  const bTone = l.bucket.tone === "good" ? "text-[#047857]" : l.bucket.tone === "weak" ? "text-[#b45309]" : "text-[#6b7280]";
  const fullText = n.link ? `${n.text}\n\n${n.link}` : n.text;
  const hasChart = !!(n.chartSpec || n.studioFig);
  const post = async () => {
    await navigator.clipboard.writeText(fullText);
    window.open("https://substack.com/notes", "substack-notes");
    setStep(hasChart ? "text" : "idle");
    if (!hasChart) onChange({ ...n, status: n.status === "draft" ? "queued" : n.status });
  };
  const copyChart = async () => { if (chartRef.current) { await copyPNG(chartRef.current); setStep("chart"); setTimeout(() => setStep("idle"), 2500); onChange({ ...n, status: n.status === "draft" ? "queued" : n.status }); } };
  return (
    <div className={`${card} overflow-hidden ${n.status === "posted" ? "ring-1 ring-[#bbf7d0]" : ""}`}>
      {/* meta bar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#f1f5f9] bg-[#fafbfc] px-4 py-2 text-[11px]">
        <span className={`rounded px-1.5 py-0.5 font-semibold ${g.cls}`} title={g.tip}>{g.label}</span>
        <span className="rounded bg-white px-1.5 py-0.5 text-[#374151] ring-1 ring-[#e5e7eb]">{fmt}</span>
        {n.topic && <span className="font-medium text-[#0c1b38]">{n.topic}</span>}
        {n.series && <span className="text-[#6b7280]">· {n.series}</span>}
        <span className="ml-auto text-[#6b7280]">{n.slot}</span>
      </div>
      {/* Substack-style note */}
      <div className="px-4 pt-3">
        <div className="flex gap-2.5">
          {me.photo ? <img src={me.photo} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" /> : <div className="h-9 w-9 shrink-0 rounded-full bg-[#0c1b38]" />}
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px]"><span className="font-semibold text-[#111827]">{me.name}</span> <span className="text-[#9ca3af]">@{me.handle} · {n.status === "posted" ? "posted" : "draft"}</span></div>
            {editing ? (
              <textarea autoFocus value={n.text} onChange={(e) => onChange({ ...n, text: e.target.value })} onBlur={() => setEditing(false)}
                rows={Math.min(16, Math.max(3, Math.ceil(n.text.length / 62) + n.text.split("\n").length))} className="mt-1 w-full resize-y rounded-lg border border-[#e5e7eb] p-2 text-[15px] leading-[1.5] text-[#111827] outline-none focus:border-[#2f6fde]" />
            ) : (
              <div onClick={() => setEditing(true)} title="Click to edit" className="mt-1 cursor-text whitespace-pre-wrap rounded-md text-[15px] leading-[1.5] text-[#111827] hover:bg-[#fafafa]">{n.text}</div>
            )}
            {n.link && (
              <div className="mt-2 flex items-center gap-2 rounded-lg border border-[#e5e7eb] px-2.5 py-1.5 text-[12px] text-[#374151]">
                <span className="text-[#9ca3af]">↗</span><span className="truncate">{links.find((x) => x.url === n.link)?.label ?? n.link}</span>
              </div>
            )}
            {!n.chartSpec && n.studioFig && (
              <div className="mt-2 overflow-hidden rounded-lg border border-[#e5e7eb]">
                <div style={{ zoom: 0.66 }}><StudioFigure ref={chartRef} id={n.studioFig} brand={brand} notes /></div>
              </div>
            )}
            {n.chartSpec && (
              <div className="mt-2 overflow-hidden rounded-lg border border-[#e5e7eb]">
                <div style={{ zoom: 0.66 }}><FreeChart ref={chartRef} spec={n.chartSpec} brand={brand} notes /></div>
              </div>
            )}
            {n.metrics && (
              <div className="mt-2 flex items-center gap-3 text-[12px] text-[#6b7280]"><span>♥ {n.metrics.likes}</span><span>↻ {n.metrics.restacks}</span><span>💬 {n.metrics.replies}</span>
                {n.postedUrl && <a href={n.postedUrl} target="_blank" rel="noreferrer" className="text-[#2f6fde]">View live note ↗</a>}</div>
            )}
          </div>
        </div>
      </div>
      {/* quality strip */}
      <div className="mt-3 flex flex-wrap items-center gap-2 px-4 text-[11.5px]">
        <button onClick={() => setOpen(!open)} className={`rounded-md px-2 py-0.5 font-semibold ${scoreTone}`} title="100 = no AI tells detected">Human {l.score}</button>
        <span className={bTone} title={`Eden 2026: ${l.bucket.breakout}% of notes in this band beat 2× the author's median likes`}>{l.chars} chars · {l.bucket.breakout}% breakout band</span>
        <span className="truncate text-[#6b7280]" title={n.source}>· {n.why}</span>
      </div>
      {open && (
        <div className="mx-4 mt-2 space-y-1 rounded-lg bg-[#f9fafb] p-2.5 text-[12px]">
          {l.flags.length ? l.flags.map((f) => <div key={f.rule}><span className="font-semibold text-[#b45309]">{f.rule}</span> <span className="text-[#6b7280]">“{f.match}”</span>: {f.hint}</div>) : <div className="text-[#047857]">No AI tells detected.</div>}
          <div className="pt-1 text-[#6b7280]">Source: {n.source}</div>
        </div>
      )}
      {/* actions */}
      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#f1f5f9] px-4 py-2.5">
        {step === "text" ? (
          <button className={`${btn} bg-[#2f6fde] text-white hover:bg-[#2559b8]`} onClick={copyChart}>2 · Copy chart, paste under the text</button>
        ) : (
          <button className={btnPrimary} onClick={post} title={n.link ? "Copies the note + link and opens Substack Notes" : "Copies the note and opens Substack Notes"}>
            {step === "chart" ? "Chart copied ✓" : hasChart ? "1 · Copy & post" : "Copy & post"}
          </button>
        )}
        <select value={n.link} onChange={(e) => onChange({ ...n, link: e.target.value })} className="h-7 max-w-[170px] rounded-md border border-[#e5e7eb] px-1.5 text-[11.5px]" title="Attach a link (renders as a post card on Substack)">
          <option value="">No link</option>{links.map((x) => <option key={x.url} value={x.url}>{x.label}</option>)}
        </select>
        {n.chartSpec ? (
          <>
            <button className={btnTiny} onClick={copyChart}>Copy chart</button>
            <button className={btnTiny} onClick={() => chartRef.current && exportPNG(chartRef.current, n.chartSpec!.title || n.topic)}>PNG</button>
            <button className={btnTiny} onClick={() => onChart({ spec: n.chartSpec!, text: n.text })}>Edit chart →</button>
            <button className={btnTiny} onClick={() => onChange({ ...n, chartSpec: null })}>Remove chart</button>
          </>
        ) : n.studioFig ? (
          <>
            <button className={btnTiny} onClick={copyChart}>Copy chart</button>
            <button className={btnTiny} onClick={() => chartRef.current && exportPNG(chartRef.current, n.topic || n.studioFig!)}>PNG</button>
          </>
        ) : (
          <button className={btnTiny} disabled={charting} onClick={onChartify}>{charting ? "Charting…" : "＋ Chart this note"}</button>
        )}
        {!n.chartSpec && (
          <select value={n.studioFig ?? ""} onChange={(e) => onChange({ ...n, studioFig: e.target.value || undefined })} className="h-7 max-w-[170px] rounded-md border border-[#e5e7eb] px-1.5 text-[11.5px]" title="Attach a Substack Studio figure">
            <option value="">No Studio figure</option>{STUDIO_FIGS.map((x) => <option key={x.id} value={x.id}>{x.num ? `Fig ${x.num}: ` : ""}{x.title}</option>)}
          </select>
        )}
        {n.chart && <button className={btnTiny} onClick={() => onChart(n.chart)} title={n.chart}>Live-data chart →</button>}
        {n.status !== "posted" && <button className={btnTiny} onClick={() => onChange({ ...n, status: "posted" }, true)} title="Saves the final wording as a voice example">Posted ✓</button>}
        <button className={btnTiny} onClick={() => onRemove(true)} title="Removes it and teaches the generator to avoid this">Reject ✕</button>
        <div className="ml-auto flex items-center gap-1">
          <input value={instr} onChange={(e) => setInstr(e.target.value)} placeholder="shorter, add a number, more casual…" className="h-7 w-44 rounded-md border border-[#e5e7eb] px-2 text-[11.5px] outline-none" onKeyDown={(e) => e.key === "Enter" && onHumanize(instr)} />
          <button className={btnTiny} disabled={busy} onClick={() => onHumanize(instr)}>{busy ? "Rewriting…" : instr ? "Rewrite" : "Humanize"}</button>
        </div>
      </div>
    </div>
  );
}

// ── Main ─────────────────────────────────────────────────────────────────────

type View = "launch" | "today" | "document" | "ideas" | "strategy" | "peers" | "analytics" | "context" | "library";
const VIEWS: { id: View; label: string; hint: string }[] = [
  { id: "today", label: "Today", hint: "Daily notes" },
  { id: "launch", label: "Launch plan", hint: "New article campaign" },
  { id: "document", label: "From documents", hint: "PDF, reports, articles" },
  { id: "ideas", label: "Idea bank", hint: "Notes, charts, articles" },
  { id: "strategy", label: "90-day strategy", hint: "Plan & targets" },
  { id: "peers", label: "Peers & replies", hint: "Learn, engage" },
  { id: "analytics", label: "Analytics", hint: "What's working" },
  { id: "library", label: "Library", hint: "Queue & posted" },
  { id: "context", label: "Context & voice", hint: "You, LinkedIn, voice" },
];

const PEER_QUERIES = ["markets", "investing", "macro", "stocks", "finance student", "equity research", "hedge fund", "quant"];

// ── Daily reply engine: 10 rising + 10 big finance creators, each with something anyone can comment on ──

interface OTarget { handle: string; name: string; bio: string; photo: string; publication: string | null; followers: number | null; subscribers: string | null; tier: "rising" | "big"; kind: "note" | "post"; targetId: string; url: string; date: string; text: string; title?: string; likes: number; replies: number }
interface OQueue { day: string; rising: OTarget[]; big: OTarget[]; scanned: number; pools: { rising: number; big: number } }
type ODone = Record<string, { day: string; status: "replied" | "skipped" }>;

function ReplyEngine({ ctx, self, active, addUsage }: { ctx: Ctx; self: string; active: boolean; addUsage: (u?: Usage[]) => void }) {
  const [queue, setQueue, qReady] = useStore<OQueue | null>("ng.out.queue", null);
  const [shown, setShown] = useStore<Record<string, string>>("ng.out.shown", {});
  const [subscribed, setSubscribed] = useStore<string[]>("ng.out.subscribed", []);
  const [done, setDone] = useStore<ODone>("ng.out.done", {});
  const [drafts, setDrafts] = useStore<Record<string, { reply: string; angle: string }>>("ng.out.drafts", {});
  const [busy, setBusy] = useState(""), [err, setErr] = useState(""), [bulk, setBulk] = useState(""), [showBulk, setShowBulk] = useState(false);
  const today = dayKey();
  const subSet = useMemo(() => new Set(subscribed.map((h) => h.toLowerCase())), [subscribed]);

  const find = useCallback(async (more = false) => {
    setBusy("find"); setErr("");
    try {
      const exclude = [...subscribed, ...(more && queue ? [...queue.rising, ...queue.big].map((t) => t.handle) : [])];
      const r = await api<Omit<OQueue, "day">>({ action: "outreach", day: today, self, exclude, shown });
      setQueue({ day: today, ...r });
      setShown((s) => { const n = { ...s }; for (const t of [...r.rising, ...r.big]) n[t.handle.toLowerCase()] = today; return n; });
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(""); }
  }, [today, self, subscribed, shown, queue, setQueue, setShown]);

  // First visit of the day: build the queue automatically (public data only, no AI cost).
  const auto = useRef(false);
  useEffect(() => { if (active && qReady && !auto.current && queue?.day !== today) { auto.current = true; void find(); } }, [active, qReady, queue, today, find]);

  const visible = (ts: OTarget[]) => ts.filter((t) => !subSet.has(t.handle.toLowerCase()) && done[t.targetId]?.status !== "skipped");
  const rising = visible(queue?.rising ?? []), big = visible(queue?.big ?? []);
  const all = [...rising, ...big], replied = all.filter((t) => done[t.targetId]?.status === "replied").length;
  const streak = useMemo(() => {
    const days = new Set(Object.values(done).filter((d) => d.status === "replied").map((d) => d.day));
    let n = 0; const d = new Date(); if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
    while (days.has(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }, [done]);
  const totalReplied = Object.values(done).filter((d) => d.status === "replied").length;

  const draftAll = async () => {
    const items = all.filter((t) => !drafts[t.targetId] && done[t.targetId]?.status !== "replied");
    if (!items.length) return;
    setBusy("draft"); setErr("");
    try {
      const r = await api<{ replies: { index: number; reply: string; angle: string }[]; usage: Usage[] }>({ action: "replies", ctx, items: items.map((t) => ({ handle: t.handle, body: t.text, url: t.url, kind: t.kind, title: t.title, tier: t.tier, followers: t.followers })) });
      addUsage(r.usage);
      setDrafts((d) => { const n = { ...d }; for (const x of r.replies) if (items[x.index]) n[items[x.index].targetId] = { reply: x.reply, angle: x.angle }; return n; });
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(""); }
  };
  const markSub = (h: string) => setSubscribed((s) => [...new Set([...s, h.toLowerCase()])]);
  const post = (t: OTarget) => {
    const d = drafts[t.targetId]?.reply;
    if (d) void navigator.clipboard.writeText(d);
    window.open(t.url, "_blank", "noopener");
    setDone((x) => ({ ...x, [t.targetId]: { day: today, status: "replied" } }));
  };

  const targetCard = (t: OTarget) => {
    const dr = drafts[t.targetId], isDone = done[t.targetId]?.status === "replied";
    return (
      <div key={t.targetId} className={`rounded-lg border p-3 text-[12.5px] ${isDone ? "border-[#bbf7d0] bg-[#f0fdf4]" : "border-[#e5e7eb] bg-white"}`}>
        <div className="flex items-start gap-2.5">
          {t.photo ? <img src={t.photo} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" /> : <div className="h-8 w-8 shrink-0 rounded-full bg-[#e5e7eb]" />}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-1.5">
              <a href={`https://substack.com/@${t.handle}`} target="_blank" rel="noreferrer" className="font-semibold text-[#0c1b38] hover:underline">{t.name}</a>
              <span className="text-[#9ca3af]">@{t.handle}</span>
            </div>
            <div className="truncate text-[11.5px] text-[#6b7280]">{fmtN(t.followers)} followers{t.publication ? ` · ${t.publication}` : ""}</div>
          </div>
          <span className="shrink-0 rounded-full bg-[#ecfdf5] px-2 py-0.5 text-[10.5px] font-medium text-[#047857]" title={t.kind === "note" ? "Replies on this Note are open to everyone" : "Free post with comments open to everyone"}>✓ free to {t.kind === "note" ? "reply" : "comment"}</span>
        </div>
        <div className="mt-2 text-[11px] text-[#6b7280]">{t.kind === "note" ? "Note" : "Article"} · {new Date(t.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · {t.likes}♥ {t.replies}💬{t.replies < 3 ? " · early, your reply will sit near the top" : ""}</div>
        {t.title && <div className="mt-1 font-semibold text-[#0c1b38]">{t.title}</div>}
        <div className="mt-1 line-clamp-4 whitespace-pre-wrap text-[#374151]">{t.text}</div>
        {dr && (
          <div className="mt-2 rounded-md bg-[#f0f7ff] p-2">
            <div className="text-[11px] text-[#2f6fde]">{dr.angle} · Human {lint(dr.reply).score}</div>
            <textarea value={dr.reply} onChange={(e) => setDrafts((d) => ({ ...d, [t.targetId]: { ...d[t.targetId], reply: e.target.value } }))} rows={3} className="mt-1 w-full rounded border border-[#dbeafe] bg-white p-1.5 text-[12.5px]" />
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button className={isDone ? btnTiny : "rounded-md bg-[#0c1b38] px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-[#1a2d55]"} onClick={() => post(t)}>{isDone ? "Replied ✓ (open again)" : dr ? "Copy reply & open" : "Open to reply"}</button>
          <button className={btnTiny} title="You're subscribed to / following them: never show again" onClick={() => markSub(t.handle)}>Already subscribed: hide forever</button>
          {!isDone && <button className={btnTiny} onClick={() => setDone((x) => ({ ...x, [t.targetId]: { day: today, status: "skipped" } }))}>Skip</button>}
        </div>
      </div>
    );
  };

  return (
    <Section title="Daily 20: reply engine" right={
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11.5px] text-[#6b7280]">{replied}/{all.length} today · {streak}-day streak · {totalReplied} all-time</span>
        <button className={btnGhost} disabled={!!busy} onClick={() => find(queue?.day === today)}>{queue?.day === today ? "Find 20 more" : "Find today’s 20"}</button>
        <button className={btnPrimary} disabled={!!busy || !all.length} onClick={draftAll}>Draft all replies</button>
      </div>}>
      <div className="mb-3 text-[12px] leading-relaxed text-[#6b7280]">
        Every day: 10 <b>rising</b> finance creators (under 4k followers, likely to reply and follow back) and 10 <b>big</b> ones (15k+, whose audience reads the top replies). Each comes with one fresh Note or free article where <b>anyone can comment</b>; notes limited to subscribers and paid-only comments are filtered out. Nobody repeats: rising creators never come back, big ones only after 30 days, and anyone you mark as subscribed is gone for good.
      </div>
      {err && <div className="mb-3"><Err msg={err} onClose={() => setErr("")} /></div>}
      {busy === "find" && <div className="mb-3"><Spinner text="Scanning finance Substack: rotating searches + the Finance leaderboard, then checking each creator’s latest Note for open replies (≈1–2 min)…" /></div>}
      {busy === "draft" && <div className="mb-3"><Spinner text={`Drafting ${all.filter((t) => !drafts[t.targetId]).length} replies: punchy for big accounts, conversational for rising ones…`} /></div>}
      {queue && (
        <div className="grid gap-4 xl:grid-cols-2">
          {([["Rising creators", rising, "Build real relationships: they notice every reply."], ["Big creators", big, "Borrow their audience: be the best reply under the post."]] as const).map(([title, ts, sub]) => (
            <div key={title} className="space-y-2.5">
              <div><div className="text-[13px] font-semibold text-[#0c1b38]">{title} <span className="font-normal text-[#9ca3af]">({ts.length})</span></div><div className="text-[11.5px] text-[#6b7280]">{sub}</div></div>
              {ts.map(targetCard)}
              {!ts.length && busy !== "find" && <div className="text-[12px] text-[#6b7280]">Nothing left in this tier today. “Find 20 more” scans a new slice.</div>}
            </div>
          ))}
        </div>
      )}
      <div className="mt-3 border-t border-[#f3f4f6] pt-2 text-[11.5px] text-[#6b7280]">
        {queue && <>Scanned {queue.scanned} creators · {queue.pools.rising} rising and {queue.pools.big} big candidates you haven’t seen. </>}
        Hidden as subscribed: {subscribed.length}. <button className="text-[#2f6fde] underline" onClick={() => setShowBulk((v) => !v)}>Paste the people you already follow</button>
        {showBulk && (
          <div className="mt-2 space-y-1.5">
            <textarea value={bulk} onChange={(e) => setBulk(e.target.value)} rows={3} placeholder="@handle, substack.com/@handle or name.substack.com, one per line or comma-separated" className={inp} />
            <div className="flex gap-2">
              <button className={btnTiny} onClick={() => { const hs = bulk.split(/[\s,]+/).map((x) => x.trim().replace(/^https?:\/\//, "").replace(/^substack\.com\/@/, "").replace(/^@/, "").replace(/\.substack\.com.*$/, "").replace(/\/.*$/, "")).filter(Boolean); setSubscribed((s) => [...new Set([...s, ...hs.map((h) => h.toLowerCase())])]); setBulk(""); setShowBulk(false); }}>Hide these forever</button>
              {subscribed.length > 0 && <button className={btnTiny} onClick={() => setSubscribed([])}>Clear list</button>}
            </div>
            {subscribed.length > 0 && <div className="text-[11px] text-[#9ca3af]">{subscribed.map((h) => `@${h}`).join(", ")}</div>}
          </div>
        )}
      </div>
    </Section>
  );
}

export default function NotesGenerator({ active, onChart, brand }: { active: boolean; onChart: (x: string | { spec?: FreeSpec; text?: string }) => void; brand: Brand }) {
  const [view, setView] = useState<View>("today");
  const [f, setF, fReady] = useStore<Fields>("ng.fields", DEFAULT_FIELDS);
  const [sync, setSync] = useStore<Sync | null>("ng.sync", null);
  const [voice, setVoice] = useStore<(Voice & { at: string }) | null>("ng.voice", null);
  const [peers, setPeers] = useStore<Peer[]>("ng.peers", []);
  const [playbook, setPlaybook] = useStore<Playbook | null>("ng.playbook", null);
  const [drafts, setDrafts, dReady] = useStore<Draft[]>("ng.drafts", []);
  const [seeded, setSeeded, sReady] = useStore<string[]>("ng.launchSeeded", []);
  const [kept, setKept] = useStore<string[]>("ng.kept", []);
  const [rejected, setRejected] = useStore<string[]>("ng.rejected", []);
  const [strat, setStrat] = useStore<Strategy | null>("ng.strategy", null);
  const [ideaBank, setIdeaBank] = useStore<Idea[]>("ng.ideas", []);
  const [history, setHistory] = useStore<{ date: string; subs: number; followers: number }[]>("ng.history", []);
  const [lastDaily, setLastDaily, ldReady] = useStore<string>("ng.lastDaily", "");
  const [usage, setUsage] = useStore<Usage[]>("ng.usage", []);
  const [busy, setBusy] = useState<string>("");
  const [err, setErr] = useState("");
  const [formats, setFormats] = useState<string[]>([]);
  const [brief, setBrief] = useState("");
  const [facts, setFacts] = useState("");
  const [rationale, setRationale] = useState("");
  const addUsage = (u?: Usage[]) => u && setUsage((x) => [...x, ...u].slice(-500));
  const spent = usage.reduce((a, u) => a + u.usd, 0);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setF((p) => ({ ...p, [k]: v }));

  // What the writer already said in the last two weeks (drafts + live notes): the planner must not repeat it.
  const [now] = useState(() => Date.now());
  const recent = useMemo(() => {
    const cut = now - 14 * 864e5;
    const ds = drafts.filter((d) => (Date.parse(d.created) >= cut && d.status !== "draft") || Date.parse(d.created) >= now - 3 * 864e5).map((d) => `[${d.format}${d.topic ? ` · ${d.topic}` : ""}] ${d.text}`);
    const ns = (sync?.notes ?? []).filter((n) => Date.parse(n.date) >= cut).map((n) => `[posted] ${n.body}`);
    return [...ds, ...ns];
  }, [drafts, sync, now]);
  // Learning loop: how the writer's posted generated notes actually performed, by format / goal / length.
  const performance = useMemo(() => {
    const done = drafts.filter((d) => d.metrics);
    if (done.length < 3) return "";
    const agg = (key: (d: Draft) => string) => {
      const m: Record<string, number[]> = {};
      done.forEach((d) => { (m[key(d)] ??= []).push(d.metrics!.likes + 3 * d.metrics!.restacks + 2 * d.metrics!.replies); });
      return Object.entries(m).map(([k, v]) => `${k} ${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1)} (n=${v.length})`).join(", ");
    };
    return `Engagement score (likes + 3×restacks + 2×replies) by format: ${agg((d) => d.format)}
By goal: ${agg((d) => d.goal)}
By length: ${agg((d) => bucketFor(d.text.length).label)}
With chart: ${agg((d) => (d.chartSpec ? "chart" : "no chart"))}`;
  }, [drafts]);
  const pubUrl = sync?.profile.publication?.url ?? `https://${f.handle}.substack.com`;
  const links = useMemo(() => [...(sync?.posts ?? []).map((a) => ({ label: `Article: ${a.title}`, url: a.url })),
    ...LAUNCHES.filter((l) => !(sync?.posts ?? []).some((a) => a.url === l.url)).map((l) => ({ label: `Article: ${l.title}`, url: l.url })),
    ...[...new Set(LAUNCHES.map((l) => l.tool))].map((u) => ({ label: "Free portfolio tool", url: u })), { label: "Subscribe page", url: `${pubUrl}/subscribe` }, { label: "Publication home", url: pubUrl }], [sync, pubUrl]);
  const me = { name: sync?.profile.name ?? "Yulian Syrotych", handle: sync?.profile.handle ?? f.handle, photo: sync?.profile.photo ?? "" };

  const ctx = useMemo((): Ctx => {
    const p = sync?.profile;
    const subs = p?.subscribers ?? null;
    return {
      name: p?.name ?? "Yulian Syrotych", handle: p?.handle ?? f.handle, bio: p?.bio ?? "", positioning: f.positioning, audience: f.audience, linkedin: f.linkedin,
      goal: `${f.goalSubs.toLocaleString()} subscribers by ${f.goalDate} and a recognised rising voice in finance on Substack`,
      pillars: f.pillars, avoid: f.avoid, upcoming: f.upcoming, voice, peerPlaybook: playbook?.playbook ?? "",
      articles: (sync?.posts ?? []).map((a) => ({ title: a.title, url: a.url, date: a.date, text: `${a.subtitle}\n${a.text}` })),
      notes: (sync?.notes ?? []).map((n) => ({ body: n.body, likes: n.likes, restacks: n.restacks, replies: n.replies, date: n.date })),
      kept, rejected, performance,
      stats: p ? `${fmtN(subs)} subscribers, ${fmtN(p.followers)} followers, ${sync?.posts.length ?? 0} articles, ${sync?.notes.length ?? 0} recent notes (synced ${sync?.at.slice(0, 10)})` : "",
    };
  }, [sync, f, voice, playbook, kept, rejected, performance]);

  const run = useCallback(async <T,>(tag: string, fn: () => Promise<T>) => {
    setBusy(tag); setErr("");
    try { return await fn(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); return null; } finally { setBusy(""); }
  }, []);

  const doSync = useCallback(() => run("sync", async () => {
    const r = await api<{ profile: Profile; notes: SNote[]; posts: SPost[] }>({ action: "sync", handle: f.handle });
    setSync({ at: new Date().toISOString(), ...r });
    // Match generated drafts to the notes actually posted, so performance flows back into the generator.
    const norm = (t: string) => t.toLowerCase().replace(/https?:\/\/\S+/g, "").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2);
    const sim = (a: string, b: string) => { const A = new Set(norm(a)), B = new Set(norm(b)); if (!A.size || !B.size) return 0; let k = 0; A.forEach((w) => B.has(w) && k++); return k / Math.min(A.size, B.size); };
    setDrafts((ds) => ds.map((d) => {
      const hit = r.notes.find((n) => sim(d.text, n.body) >= 0.7);
      return hit ? { ...d, status: "posted", postedUrl: hit.url, metrics: { likes: hit.likes, restacks: hit.restacks, replies: hit.replies } } : d;
    }));
    const today = dayKey();
    setHistory((h) => [...h.filter((x) => x.date !== today), { date: today, subs: r.profile.subscribers ?? 0, followers: r.profile.followers ?? 0 }].sort((a, b) => a.date.localeCompare(b.date)));
    return r;
  }), [run, f.handle, setSync, setHistory, setDrafts]);

  const addDrafts = (notes: GenNote[], origin: string) =>
    setDrafts((d) => [...notes.map((n): Draft => ({ ...n, status: "draft", origin, created: new Date().toISOString() })), ...d].slice(0, 400));

  const generate = useCallback((mode: "daily" | "document" | "article" | "custom", extra: Record<string, unknown> = {}, origin = "Daily") => run(`gen-${mode}`, async () => {
    const r = await api<{ notes: GenNote[]; usage: Usage[]; facts: string; rationale: string }>({ action: "generate", mode, ctx, count: f.dailyCount, formats, brief, recent, subscribeUrl: `${pubUrl}/subscribe`, extra: f.extraTickers.split(/[,\s]+/).filter(Boolean), ...extra });
    addUsage(r.usage); if (r.facts) setFacts(r.facts); if (r.rationale) setRationale(r.rationale);
    addDrafts(r.notes, origin);
    if (mode === "daily") setLastDaily(dayKey());
    return r;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [run, ctx, f.dailyCount, f.extraTickers, formats, brief, recent, pubUrl]);

  // First open: sync the live Substack once; optional auto-generation of today's batch.
  const booted = useRef(false);
  useEffect(() => {
    if (!active || !fReady || !ldReady || booted.current) return;
    booted.current = true;
    (async () => {
      const stale = !sync || Date.now() - Date.parse(sync.at) > 6 * 3600e3;
      if (stale) await doSync();
      if (f.autoDaily && lastDaily !== dayKey()) await generate("daily");
    })();
  }, [active, fReady, ldReady, sync, doSync, f.autoDaily, lastDaily, generate]);

  const updateDraft = (d: Draft, keep?: boolean) => {
    setDrafts((xs) => xs.map((x) => (x.id === d.id ? d : x)));
    if (keep) setKept((k) => [...k.filter((t) => t !== d.text), d.text].slice(-60));
  };
  const removeDraft = (d: Draft, reject: boolean) => {
    setDrafts((xs) => xs.filter((x) => x.id !== d.id));
    if (reject) setRejected((r) => [...r, d.text].slice(-40));
  };
  const [rewriting, setRewriting] = useState("");
  const humanize = async (d: Draft, instruction: string) => {
    setRewriting(d.id); setErr("");
    try { const r = await api<{ text: string; usage: Usage[] }>({ action: "humanize", ctx, text: d.text, instruction }); addUsage(r.usage); updateDraft({ ...d, text: r.text }); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setRewriting(""); }
  };
  const [charting, setCharting] = useState("");
  const chartify = async (d: Draft) => {
    setCharting(d.id); setErr("");
    try {
      const r = await fetch("/api/graphs/freeform", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "build", text: d.text, hint: "A chart for a Substack Note: ≤ 8 categories, short labels, title states the takeaway." }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      addUsage(j.usage); updateDraft({ ...d, chartSpec: j.spec });
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setCharting(""); }
  };
  // Launch plans ship with the code: load each hand-written note once (removing one later keeps it removed).
  useEffect(() => {
    if (!dReady || !sReady) return;
    const add: Draft[] = LAUNCHES.flatMap((pl) => pl.notes.filter((n) => !seeded.includes(n.id)).map((n): Draft => ({
      id: n.id, format: n.format, topic: n.topic, goal: n.goal, text: n.text, why: n.why, slot: n.slot, chart: "", chartSpec: null,
      link: n.link === "article" ? pl.url : n.link === "tool" ? pl.tool : "", source: n.source, series: pl.title,
      status: "draft", origin: `Launch: ${pl.id}`, created: new Date().toISOString(), day: n.day, studioFig: n.studioFig || undefined,
    })));
    if (!add.length) return;
    setDrafts((d) => [...add.filter((a) => !d.some((x) => x.id === a.id)), ...d]);
    setSeeded((x) => [...x, ...add.map((a) => a.id)]);
  }, [dReady, sReady, seeded, setDrafts, setSeeded]);
  // While a campaign has notes due today, open on it.
  const jumped = useRef(false);
  useEffect(() => {
    if (jumped.current || !dReady) return;
    jumped.current = true;
    const due = LAUNCHES.flatMap((pl) => pl.notes).filter((n) => n.day === dayKey() && !drafts.some((d) => d.id === n.id && d.status === "posted"));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (due.length) setView("launch");
  }, [dReady, drafts]);

  const renderDrafts = (list: Draft[]) => list.map((d) => <NoteCard key={d.id} n={d} me={me} brand={brand} links={links} busy={rewriting === d.id} charting={charting === d.id}
    onChange={updateDraft} onRemove={(r) => removeDraft(d, r)} onHumanize={(i) => humanize(d, i)} onChart={onChart} onChartify={() => chartify(d)} />);

  // ── Derived analytics ──────────────────────────────────────────────────────
  const A = useMemo(() => {
    const ns = sync?.notes ?? [];
    const score = (n: SNote) => n.likes + 3 * n.restacks + 2 * n.replies;
    const byBucket = BUCKETS.map(({ b }) => { const xs = ns.filter((n) => bucketFor(n.body.length).id === b.id); return { name: b.label.replace(" (dead zone)", "*"), notes: xs.length, avg: xs.length ? +(xs.reduce((a, n) => a + n.likes, 0) / xs.length).toFixed(1) : 0 }; });
    const hours = Array.from({ length: 24 }, (_, h) => ({ h, xs: [] as SNote[] }));
    ns.forEach((n) => { const h = Number(new Date(n.date).toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "America/New_York" })) % 24; hours[h].xs.push(n); });
    const byHour = hours.filter((x) => x.xs.length).map((x) => ({ name: `${x.h}:00`, notes: x.xs.length, avg: +(x.xs.reduce((a, n) => a + n.likes, 0) / x.xs.length).toFixed(1) }));
    const days: Record<string, { n: number; likes: number }> = {};
    ns.forEach((n) => { const k = n.date.slice(0, 10); days[k] ??= { n: 0, likes: 0 }; days[k].n++; days[k].likes += n.likes; });
    const daily = Object.entries(days).sort().map(([d, v]) => ({ name: d.slice(5), notes: v.n, likes: v.likes }));
    const totalLikes = ns.reduce((a, n) => a + n.likes, 0);
    const human = ns.length ? Math.round(ns.reduce((a, n) => a + lint(n.body).score, 0) / ns.length) : 0;
    const top = [...ns].sort((a, b) => score(b) - score(a)).slice(0, 6);
    const withImg = ns.filter((n) => n.hasImage), noImg = ns.filter((n) => !n.hasImage);
    const avg = (xs: SNote[]) => (xs.length ? xs.reduce((a, n) => a + n.likes, 0) / xs.length : 0);
    const series = ns.filter((n) => /guess the stock/i.test(n.body));
    const span = ns.length ? Math.max(1, daysBetween(ns.at(-1)!.date.slice(0, 10), ns[0].date.slice(0, 10)) + 1) : 1;
    const summary = ns.length ? [
      `${ns.length} notes over ${span} days (${(ns.length / span).toFixed(1)}/day). ${totalLikes} likes total, avg ${avg(ns).toFixed(1)}, ${ns.reduce((a, n) => a + n.restacks, 0)} restacks, ${ns.reduce((a, n) => a + n.replies, 0)} replies.`,
      `Avg likes by length: ${byBucket.filter((b) => b.notes).map((b) => `${b.name} ${b.avg} (n=${b.notes})`).join("; ")}.`,
      `With image avg ${avg(withImg).toFixed(1)} (n=${withImg.length}) vs text-only ${avg(noImg).toFixed(1)} (n=${noImg.length}). Guess the Stock notes avg ${avg(series).toFixed(1)} (n=${series.length}).`,
      `Top notes: ${top.slice(0, 3).map((n) => `“${n.body.slice(0, 90)}” (${n.likes}♥)`).join(" | ")}.`,
      `Articles: ${(sync?.posts ?? []).map((p) => `${p.title} (${p.likes}♥ ${p.restacks}↻ ${p.comments}💬)`).join("; ")}.`,
      `Subscriber history: ${history.map((h) => `${h.date} ${h.subs}`).join(", ")}.`,
    ].join("\n") : "";
    return { byBucket, byHour, daily, totalLikes, human, top, summary, avgLikes: avg(ns), imgLift: [avg(withImg), avg(noImg)] as const, perDay: ns.length / span };
  }, [sync, history]);

  // Goal pace
  const subs = sync?.profile.subscribers ?? 0;
  const daysLeft = Math.max(1, daysBetween(dayKey(), f.goalDate));
  const neededPerDay = Math.max(0, (f.goalSubs - subs) / daysLeft);
  const first = history[0];
  const pace = first && history.length > 1 ? (subs - first.subs) / Math.max(1, daysBetween(first.date, dayKey())) : null;
  const goalCurve = useMemo(() => {
    const start = first?.date ?? dayKey(); const s0 = first?.subs ?? subs;
    const total = Math.max(1, daysBetween(start, f.goalDate));
    const pts: { date: string; goal: number; actual?: number; plan?: number }[] = [];
    for (let i = 0; i <= total; i += 7) {
      const d = new Date(Date.parse(start) + i * 864e5).toISOString().slice(0, 10);
      // Compounding path from today's base to the goal: growth on Substack is network-driven, so it accelerates.
      const g = Math.round(s0 * Math.pow(Math.max(f.goalSubs, s0 + 1) / Math.max(s0, 1), i / total));
      pts.push({ date: d, goal: g });
    }
    history.forEach((h) => { const p = pts.find((x) => x.date >= h.date); if (p) p.actual = h.subs; });
    strat?.targets.forEach((t) => { const p = pts.find((x) => x.date >= t.date); if (p) p.plan = t.subscribers; });
    return pts;
  }, [first, subs, f.goalDate, f.goalSubs, history, strat]);

  const todays = drafts.filter((d) => d.created.slice(0, 10) === new Date().toISOString().slice(0, 10) && d.origin === "Daily");
  const p = sync?.profile;

  // ── Views ──────────────────────────────────────────────────────────────────

  const Header = (
    <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <Kpi k="Subscribers" v={fmtN(p?.subscribers)} sub={pace != null ? `${pace >= 0 ? "+" : ""}${pace.toFixed(1)}/day since ${first?.date.slice(5)}` : p?.subscriberText} tone={pace != null && pace >= neededPerDay ? "up" : undefined} />
      <Kpi k="Followers" v={fmtN(p?.followers)} />
      <Kpi k={`Goal · ${f.goalDate.slice(5)}`} v={fmtN(f.goalSubs)} sub={`${((subs / f.goalSubs) * 100).toFixed(1)}% there · ${daysLeft} days left`} />
      <Kpi k="Needed pace" v={`${neededPerDay.toFixed(1)}/day`} sub={pace != null ? (pace >= neededPerDay ? "On pace" : `${(neededPerDay - pace).toFixed(1)}/day short`) : "Sync daily to track pace"} tone={pace != null ? (pace >= neededPerDay ? "up" : "down") : undefined} />
      <Kpi k="Notes / day" v={A.perDay.toFixed(1)} sub={`avg ${A.avgLikes.toFixed(1)} likes · target 3–5/day`} tone={A.perDay >= 3 ? "up" : "down"} />
      <Kpi k="Human score" v={A.human ? String(A.human) : "—"} sub="Your posted notes, AI-tell linter" tone={A.human >= 85 ? "up" : A.human ? "down" : undefined} />
    </div>
  );

  const today = (
    <div className="space-y-4">
      <Section title={`Today · ${new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}`}
        right={<div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-[12px] text-[#6b7280]"><input type="checkbox" checked={f.autoDaily} onChange={(e) => set("autoDaily", e.target.checked)} /> Auto-generate when I open the tab</label>
          <select value={f.dailyCount} onChange={(e) => set("dailyCount", Number(e.target.value))} className="h-8 rounded-lg border border-[#e5e7eb] px-2 text-[12.5px]">{[3, 4, 5, 6, 8, 10].map((n) => <option key={n} value={n}>{n} notes</option>)}</select>
          <button className={btnPrimary} disabled={!!busy} onClick={() => generate("daily")}>{lastDaily === dayKey() ? "Generate more" : "Generate today’s notes"}</button>
        </div>}>
        <div className="grid gap-3 md:grid-cols-[1fr_320px]">
          <div className="space-y-2">
            <div className={lbl}>Formats (leave empty for an auto mix)</div>
            <Chips options={FORMATS} value={formats} onChange={setFormats} />
            <input value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="Optional steer for today, e.g. ‘lean into the Nvidia earnings’ or ‘one note about my GPU article’" className={inp} />
            <input value={f.extraTickers} onChange={(e) => set("extraTickers", e.target.value)} placeholder="Extra tickers for the live fact sheet (e.g. AAPL, TSLA, ^N225)" className={inp} />
          </div>
          <div className="rounded-lg bg-[#f8fafc] p-3 text-[12px] leading-relaxed text-[#475569]">
            <div className="mb-1 font-semibold text-[#0c1b38]">Daily routine (≈25 min)</div>
            1. Generate, then edit until each one sounds like you (edits teach the voice).<br />
            2. Post 3–5 spread through the day; quiet hours (6–8am ET, weekends) have a small edge.<br />
            3. <button className="text-[#2f6fde] underline" onClick={() => setView("peers")}>Reply to today’s 20 creators</button>: 10 rising + 10 big, all open to free comments.<br />
            4. Restack one good finance post with a line of your own.<br />
            5. Sync and mark what you posted.
          </div>
        </div>
        {busy === "gen-daily" && <div className="mt-3"><Spinner text="Scanning ~90 markets and today’s headlines, planning fresh topics against your last 2 weeks, writing, charting and de-AI-ing…" /></div>}
        {rationale && busy !== "gen-daily" && <div className="mt-3 rounded-lg bg-[#f0f7ff] px-3 py-2 text-[12px] text-[#1e3a8a]"><span className="font-semibold">Editor’s plan:</span> {rationale}</div>}
      </Section>
      {todays.length > 0 ? <div className="grid gap-3 xl:grid-cols-2">{renderDrafts(todays)}</div>
        : <div className={`${card} p-8 text-center text-[13px] text-[#6b7280]`}>No notes generated today yet.{!voice && <> Tip: build your <button className="text-[#2f6fde] underline" onClick={() => setView("context")}>voice fingerprint</button> first so drafts sound like you.</>}</div>}
      {facts && <details className={`${card} p-4 text-[12px]`}><summary className="cursor-pointer font-medium text-[#0c1b38]">Today’s topic pool (unusual movers, league tables, headlines, anniversaries)</summary><pre className="mt-2 whitespace-pre-wrap text-[11.5px] text-[#475569]">{facts}</pre></details>}
    </div>
  );

  const [doc, setDoc] = useState<{ name: string; text: string; pages: number; chars: number } | null>(null);
  const [docCount, setDocCount] = useState(6);
  const [articleId, setArticleId] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const upload = (file: File) => run("upload", async () => {
    const fd = new FormData(); fd.set("file", file);
    const r = await fetch("/api/notes/extract", { method: "POST", body: fd }); const j = await r.json();
    if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
    setDoc(j);
  });
  const docDrafts = drafts.filter((d) => d.origin.startsWith("Doc:") || d.origin.startsWith("Article:"));
  const documentView = (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Extract notes from a document">
          <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const fl = e.dataTransfer.files[0]; if (fl) upload(fl); }} onClick={() => fileRef.current?.click()}
            className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#d1d5db] bg-[#fafafa] px-4 py-8 text-center text-[13px] text-[#6b7280] hover:border-[#2f6fde]">
            <input ref={fileRef} type="file" accept=".pdf,.txt,.md,.csv,.html,.htm,.xlsx,.xls" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            {busy === "upload" ? <Spinner text="Reading document…" /> : doc ? <><div className="font-medium text-[#0c1b38]">{doc.name}</div><div>{doc.pages ? `${doc.pages} pages · ` : ""}{Math.round(doc.chars / 1000)}k characters · click to replace</div></> : <>Drop a PDF, broker/sell-side report, 10-K, class notes, spreadsheet or draft<br /><span className="text-[11.5px]">PDF · XLSX · CSV · TXT · MD · HTML</span></>}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <select value={docCount} onChange={(e) => setDocCount(Number(e.target.value))} className="h-8 rounded-lg border border-[#e5e7eb] px-2 text-[12.5px]">{[3, 5, 6, 8, 10, 15].map((n) => <option key={n} value={n}>{n} notes</option>)}</select>
            <input value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="Angle (optional): ‘focus on the margin data’" className={`${inp} h-8 flex-1`} />
            <button className={btnPrimary} disabled={!doc || !!busy} onClick={() => generate("document", { doc: doc!.text, docName: doc!.name, count: docCount }, `Doc: ${doc!.name}`)}>Extract notes</button>
          </div>
          {busy === "gen-document" && <div className="mt-3"><Spinner text="Finding the sharpest claims and numbers…" /></div>}
        </Section>
        <Section title="Repurpose one of your articles">
          <div className="space-y-1.5">
            {(sync?.posts ?? []).map((a) => (
              <label key={a.id} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-[13px] ${articleId === a.id ? "border-[#0c1b38] bg-[#f8fafc]" : "border-[#e5e7eb]"}`}>
                <input type="radio" checked={articleId === a.id} onChange={() => setArticleId(a.id)} className="mt-1" />
                <span><span className="font-medium text-[#0c1b38]">{a.title}</span><br /><span className="text-[11.5px] text-[#6b7280]">{a.date.slice(0, 10)} · {a.words.toLocaleString()} words · {a.likes}♥ {a.restacks}↻</span></span>
              </label>
            ))}
            {!sync?.posts.length && <div className="text-[12.5px] text-[#6b7280]">Sync your Substack to list articles.</div>}
          </div>
          <div className="mt-3 flex justify-end">
            <button className={btnPrimary} disabled={!articleId || !!busy} onClick={() => {
              const a = sync!.posts.find((x) => x.id === articleId)!;
              generate("article", { doc: `${a.title}\n${a.subtitle}\n\n${a.text}`, docName: a.title, count: docCount }, `Article: ${a.title}`);
            }}>Turn into {docCount} notes</button>
          </div>
          {busy === "gen-article" && <div className="mt-3"><Spinner text="Splitting the article into standalone notes…" /></div>}
        </Section>
      </div>
      {docDrafts.length > 0 && <div className="grid gap-3 xl:grid-cols-2">{renderDrafts(docDrafts.slice(0, 30))}</div>}
    </div>
  );

  const [ideaFocus, setIdeaFocus] = useState("");
  const ideasView = (
    <div className="space-y-4">
      <Section title="Idea bank" right={<div className="flex gap-2">
        <input value={ideaFocus} onChange={(e) => setIdeaFocus(e.target.value)} placeholder="Focus (optional): ‘rates’, ‘AI capex’, ‘Europe’" className={`${inp} h-8 w-72`} />
        <button className={btnPrimary} disabled={!!busy} onClick={() => run("ideas", async () => { const r = await api<{ ideas: Idea[]; usage: Usage[] }>({ action: "ideas", ctx, focus: ideaFocus }); addUsage(r.usage); setIdeaBank((b) => [...r.ideas, ...b].slice(0, 80)); })}>Generate 16 ideas</button>
      </div>}>
        {busy === "ideas" && <Spinner text="Scanning live markets and your pillars for timely angles…" />}
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {ideaBank.map((i, k) => (
            <div key={k} className="rounded-lg border border-[#e5e7eb] p-3">
              <div className="mb-1 flex items-center gap-2 text-[11px]"><span className="rounded bg-[#eef2ff] px-1.5 py-0.5 font-medium uppercase text-[#1e3a8a]">{i.kind}</span><span className="text-[#9ca3af]">{i.source}</span>
                <button className="ml-auto text-[#9ca3af] hover:text-[#b91c1c]" onClick={() => setIdeaBank((b) => b.filter((_, j) => j !== k))}>×</button></div>
              <div className="text-[13.5px] font-medium text-[#0c1b38]">{i.title}</div>
              <div className="mt-1 text-[12.5px] text-[#374151]">{i.angle}</div>
              <div className="mt-1 text-[11.5px] text-[#6b7280]">{i.why}</div>
              <div className="mt-2 flex gap-1.5">
                <button className={btnTiny} disabled={!!busy} onClick={() => { generate("custom", { brief: `${i.title}. ${i.angle}`, count: 3, withFacts: true }, "Idea"); setView("library"); }}>Draft 3 notes</button>
                {i.chart && <button className={btnTiny} onClick={() => onChart(i.chart)}>Build chart →</button>}
              </div>
            </div>
          ))}
        </div>
        {!ideaBank.length && busy !== "ideas" && <div className="text-[12.5px] text-[#6b7280]">Generate ideas grounded in today’s market moves, your pillars and your upcoming article.</div>}
      </Section>
    </div>
  );

  const strategyView = (
    <div className="space-y-4">
      <Section title="90-day growth plan" right={<div className="flex items-center gap-2 text-[12px]">
        <span className="text-[#6b7280]">Goal</span>
        <input type="number" value={f.goalSubs} onChange={(e) => set("goalSubs", Number(e.target.value))} className="h-8 w-24 rounded-lg border border-[#e5e7eb] px-2" />
        <span className="text-[#6b7280]">subs by</span>
        <input type="date" value={f.goalDate} onChange={(e) => set("goalDate", e.target.value)} className="h-8 rounded-lg border border-[#e5e7eb] px-2" />
        <button className={btnPrimary} disabled={!!busy} onClick={() => run("strategy", async () => { const r = await api<Strategy & { usage: Usage[] }>({ action: "strategy", ctx, analytics: A.summary }); addUsage(r.usage); setStrat({ ...r, at: new Date().toISOString() }); })}>{strat ? "Rebuild plan" : "Build my plan"}</button>
      </div>}>
        {busy === "strategy" && <Spinner text="Building a plan from your voice, analytics and peers (≈1 min)…" />}
        <div className="h-[260px]">
          <ResponsiveContainer>
            <LineChart data={goalCurve} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="#eef0f3" vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(d: string) => d.slice(5)} />
              <YAxis tick={{ fontSize: 11 }} width={48} />
              <Tooltip />
              <Line dataKey="goal" name="Path to goal" stroke={GREY} strokeDasharray="4 4" dot={false} />
              <Line dataKey="plan" name="Plan target" stroke={BLUE} connectNulls dot={{ r: 2 }} />
              <Line dataKey="actual" name="Actual" stroke={NAVY} strokeWidth={2.5} connectNulls dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        {strat && (
          <div className="mt-4 space-y-5 text-[13px] text-[#1f2937]">
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-lg bg-[#f8fafc] p-3"><div className={lbl}>Diagnosis</div><p className="mt-1 leading-relaxed">{strat.diagnosis}</p></div>
              <div className="rounded-lg bg-[#f8fafc] p-3"><div className={lbl}>Position to own</div><p className="mt-1 leading-relaxed">{strat.northStar}</p></div>
            </div>
            <div className="grid gap-3 lg:grid-cols-3">
              {strat.phases.map((ph) => (
                <div key={ph.name} className="rounded-lg border border-[#e5e7eb] p-3">
                  <div className="font-semibold text-[#0c1b38]">{ph.name} <span className="font-normal text-[#6b7280]">· weeks {ph.weeks}</span></div>
                  <div className="mt-1 text-[12.5px] text-[#475569]">{ph.focus}</div>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-[12.5px]">{ph.actions.map((a) => <li key={a}>{a}</li>)}</ul>
                  <div className="mt-2 text-[11.5px] text-[#6b7280]">KPIs: {ph.kpis.join(" · ")}</div>
                </div>
              ))}
            </div>
            <div className="grid gap-3 lg:grid-cols-2">
              <div><div className={lbl}>Daily routine</div><table className="mt-1 w-full text-[12.5px]"><tbody>{strat.dailyRoutine.map((r) => <tr key={r.time + r.task} className="border-b border-[#f1f5f9]"><td className="py-1 pr-3 text-[#6b7280]">{r.time}</td><td>{r.task}</td><td className="text-right text-[#9ca3af]">{r.minutes}m</td></tr>)}</tbody></table></div>
              <div><div className={lbl}>Weekly cadence</div><table className="mt-1 w-full text-[12.5px]"><tbody>{strat.weeklyCadence.map((r) => <tr key={r.day} className="border-b border-[#f1f5f9]"><td className="py-1 pr-3 font-medium">{r.day}</td><td>{r.notes}</td><td className="text-[#6b7280]">{r.other}</td></tr>)}</tbody></table></div>
            </div>
            <div><div className={lbl}>Weekly targets</div>
              <div className="mt-1 grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-7">{strat.targets.map((t) => <div key={t.week} className="rounded-md border border-[#e5e7eb] p-2 text-[11.5px]"><div className="font-semibold text-[#0c1b38]">W{t.week} · {fmtN(t.subscribers)}</div><div className="text-[#6b7280]">{t.date.slice(5)} · {fmtN(t.followers)} fol.</div><div className="mt-0.5">{t.milestone}</div></div>)}</div></div>
            <div className="grid gap-3 lg:grid-cols-2">
              <div><div className={lbl}>Recurring series</div>{strat.series.map((s) => <div key={s.name} className="mt-2 rounded-md bg-[#f8fafc] p-2.5 text-[12.5px]"><span className="font-semibold">{s.name}</span> <span className="text-[#6b7280]">· {s.cadence}</span><div>{s.format}</div><div className="text-[11.5px] text-[#6b7280]">{s.why}</div></div>)}</div>
              <div><div className={lbl}>Article pipeline</div>{strat.articles.map((a) => <div key={a.title} className="mt-2 rounded-md bg-[#f8fafc] p-2.5 text-[12.5px]"><span className="font-semibold">W{a.week}: {a.title}</span><div>{a.hook}</div><div className="text-[11.5px] text-[#6b7280]">Data: {a.data}</div>
                <button className={`${btnTiny} mt-1`} onClick={() => onChart(`${a.title}: ${a.data}`)}>Chart the core exhibit →</button></div>)}</div>
            </div>
            <div className="grid gap-3 lg:grid-cols-3">
              <div><div className={lbl}>Collaborations</div><ul className="mt-1 list-disc space-y-1 pl-4 text-[12.5px]">{strat.collaborations.map((x) => <li key={x}>{x}</li>)}</ul></div>
              <div><div className={lbl}>Stop doing</div><ul className="mt-1 list-disc space-y-1 pl-4 text-[12.5px]">{strat.stopDoing.map((x) => <li key={x}>{x}</li>)}</ul></div>
              <div><div className={lbl}>Experiments</div>{strat.experiments.map((x) => <div key={x.hypothesis} className="mt-1 text-[12.5px]"><span className="font-medium">{x.hypothesis}</span><div className="text-[#6b7280]">{x.test} → {x.metric}</div></div>)}</div>
            </div>
            <div className="text-[11px] text-[#9ca3af]">Built {strat.at.slice(0, 10)}. Rebuild weekly after syncing so it adapts to what’s working.</div>
          </div>
        )}
      </Section>
    </div>
  );

  const [peerHandle, setPeerHandle] = useState("");
  const [found, setFound] = useState<{ handle: string; name: string; bio: string; publication: string | null; followers: number | null; subscribers: number | null }[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, { reply: string; angle: string }>>({});
  const addPeer = (h: string) => run(`peer-${h}`, async () => {
    const r = await api<{ profile: Profile; notes: SNote[] }>({ action: "peer", handle: h });
    setPeers((ps) => [...ps.filter((x) => x.handle !== r.profile.handle), { handle: r.profile.handle, name: r.profile.name, bio: r.profile.bio, photo: r.profile.photo, followers: r.profile.followers, subscribers: r.profile.subscribers, notes: r.notes, at: new Date().toISOString() }]);
  });
  const feed = useMemo(() => peers.flatMap((pr) => pr.notes.slice(0, 6).map((n) => ({ ...n, handle: pr.handle, name: pr.name }))).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30), [peers]);
  const peersView = (
    <div className="space-y-4">
      <ReplyEngine ctx={ctx} self={f.handle} active={active && view === "peers"} addUsage={addUsage} />
      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <Section title="Creators to learn from" right={<button className={btnGhost} disabled={!!busy} onClick={() => run("search", async () => { const r = await api<{ results: typeof found }>({ action: "search", queries: PEER_QUERIES }); setFound(r.results.sort((a, b) => (b.followers ?? 0) - (a.followers ?? 0)).slice(0, 30)); })}>Discover finance creators</button>}>
          <div className="flex gap-2">
            <input value={peerHandle} onChange={(e) => setPeerHandle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && peerHandle && (addPeer(peerHandle), setPeerHandle(""))} placeholder="@handle or substack.com/@handle" className={`${inp} h-8`} />
            <button className={btnPrimary} disabled={!peerHandle || !!busy} onClick={() => { addPeer(peerHandle); setPeerHandle(""); }}>Add</button>
          </div>
          {busy.startsWith("peer-") && <div className="mt-2"><Spinner text="Fetching their notes…" /></div>}
          <div className="mt-3 space-y-1.5">
            {peers.map((pr) => {
              const sorted = [...pr.notes].sort((a, b) => a.likes - b.likes); const med = sorted.length ? sorted[Math.floor(sorted.length / 2)].likes : 0;
              return (
                <div key={pr.handle} className="flex items-center gap-2.5 rounded-lg border border-[#e5e7eb] p-2 text-[12.5px]">
                  {pr.photo && <img src={pr.photo} alt="" className="h-7 w-7 rounded-full object-cover" />}
                  <div className="min-w-0 flex-1"><a href={`https://substack.com/@${pr.handle}`} target="_blank" rel="noreferrer" className="font-medium text-[#0c1b38] hover:underline">{pr.name}</a> <span className="text-[#9ca3af]">@{pr.handle}</span>
                    <div className="truncate text-[11.5px] text-[#6b7280]">{fmtN(pr.subscribers)} subs · {fmtN(pr.followers)} followers · {pr.notes.length} notes · median {med}♥</div></div>
                  <button className="text-[#9ca3af] hover:text-[#b91c1c]" onClick={() => setPeers((ps) => ps.filter((x) => x.handle !== pr.handle))}>×</button>
                </div>
              );
            })}
            {!peers.length && <div className="text-[12.5px] text-[#6b7280]">Add 5–10 finance creators a few steps ahead of you (1k–50k subs) whose style is close to yours. Use Discover, or paste handles of writers you read.</div>}
          </div>
          {found.length > 0 && (
            <div className="mt-3 max-h-[280px] space-y-1 overflow-auto rounded-lg bg-[#f9fafb] p-2">
              {found.map((u) => (
                <div key={u.handle} className="flex items-center gap-2 text-[12px]">
                  <button className={btnTiny} disabled={peers.some((x) => x.handle === u.handle) || !!busy} onClick={() => addPeer(u.handle)}>+</button>
                  <span className="font-medium">{u.name}</span><span className="text-[#9ca3af]">@{u.handle} · {u.publication} · {fmtN(u.followers)} fol.</span>
                  <span className="truncate text-[#6b7280]">{u.bio}</span>
                </div>
              ))}
            </div>
          )}
          <div className="mt-3 flex justify-end gap-2">
            <button className={btnGhost} disabled={!peers.length || !!busy} onClick={() => Promise.all(peers.map((pr) => addPeer(pr.handle)))}>Refresh notes</button>
            <button className={btnPrimary} disabled={!peers.length || !!busy} onClick={() => run("learn", async () => {
              const r = await api<Playbook & { usage: Usage[] }>({ action: "peers", ctx, peers: peers.map((pr) => ({ ...pr, notes: pr.notes.map((n) => ({ body: n.body, likes: n.likes, restacks: n.restacks, replies: n.replies, date: n.date })) })) });
              addUsage(r.usage); setPlaybook({ ...r, at: new Date().toISOString() });
            })}>Learn their playbook</button>
          </div>
          {busy === "learn" && <div className="mt-2"><Spinner text="Comparing each creator’s top notes with their median…" /></div>}
        </Section>
        <Section title="Learned playbook" right={playbook && <span className="text-[11px] text-[#9ca3af]">feeds every generation · {playbook.at.slice(0, 10)}</span>}>
          {playbook ? (
            <div className="space-y-3 text-[12.5px]">
              <pre className="whitespace-pre-wrap font-sans leading-relaxed text-[#1f2937]">{playbook.playbook}</pre>
              <div><div className={lbl}>Hook templates</div><ul className="mt-1 list-disc pl-4">{playbook.hooks.map((h) => <li key={h}>{h}</li>)}</ul></div>
              <div><div className={lbl}>Whitespace you can own</div><ul className="mt-1 list-disc pl-4">{playbook.whitespace.map((h) => <li key={h}>{h}</li>)}</ul></div>
              <div><div className={lbl}>Formats that work</div>{playbook.formats.map((x) => <div key={x.name} className="mt-1.5 rounded-md bg-[#f8fafc] p-2"><span className="font-semibold">{x.name}</span>: {x.structure}<div className="text-[11.5px] text-[#6b7280]">{x.evidence}</div></div>)}</div>
            </div>
          ) : <div className="text-[12.5px] text-[#6b7280]">Add creators and run “Learn their playbook”. The patterns (never their words) get injected into every note the generator writes.</div>}
        </Section>
      </div>
      <Section title="Engagement queue: reply to peers" right={<button className={btnPrimary} disabled={!feed.length || !!busy} onClick={() => run("replies", async () => {
        const items = feed.slice(0, 10);
        const r = await api<{ replies: { index: number; reply: string; angle: string }[]; usage: Usage[] }>({ action: "replies", ctx, items: items.map((n) => ({ handle: n.handle, body: n.body, url: n.url })) });
        addUsage(r.usage); setReplyDrafts(Object.fromEntries(r.replies.filter((x) => items[x.index]).map((x) => [items[x.index].id, { reply: x.reply, angle: x.angle }])));
      })}>Draft replies to the latest 10</button>}>
        {busy === "replies" && <Spinner text="Drafting replies that add something…" />}
        <div className="grid gap-3 xl:grid-cols-2">
          {feed.map((n) => (
            <div key={n.id} className="rounded-lg border border-[#e5e7eb] p-3 text-[12.5px]">
              <div className="mb-1 flex items-center gap-2 text-[11.5px] text-[#6b7280]"><span className="font-medium text-[#0c1b38]">{n.name}</span> · {new Date(n.date).toLocaleDateString()} · {n.likes}♥ {n.restacks}↻ {n.replies}💬
                <a href={n.url} target="_blank" rel="noreferrer" className="ml-auto text-[#2f6fde]">Open note ↗</a></div>
              <div className="line-clamp-4 whitespace-pre-wrap text-[#374151]">{n.body}</div>
              {replyDrafts[n.id] && (
                <div className="mt-2 rounded-md bg-[#f0f7ff] p-2">
                  <div className="text-[11px] text-[#2f6fde]">{replyDrafts[n.id].angle} · Human {lint(replyDrafts[n.id].reply).score}</div>
                  <textarea value={replyDrafts[n.id].reply} onChange={(e) => setReplyDrafts((r) => ({ ...r, [n.id]: { ...r[n.id], reply: e.target.value } }))} rows={3} className="mt-1 w-full rounded border border-[#dbeafe] bg-white p-1.5 text-[12.5px]" />
                  <button className={btnTiny} onClick={() => { navigator.clipboard.writeText(replyDrafts[n.id].reply); window.open(n.url, "_blank", "noopener"); }}>Copy & open</button>
                </div>
              )}
            </div>
          ))}
        </div>
        {!feed.length && <div className="text-[12.5px] text-[#6b7280]">Add peers to fill the queue.</div>}
      </Section>
    </div>
  );

  const analyticsView = (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Notes & likes per day">
          <div className="h-[220px]"><ResponsiveContainer><BarChart data={A.daily}><CartesianGrid stroke="#eef0f3" vertical={false} /><XAxis dataKey="name" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} width={30} /><Tooltip /><Bar dataKey="likes" name="Likes" fill={NAVY} /><Bar dataKey="notes" name="Notes" fill={GREY} /></BarChart></ResponsiveContainer></div>
        </Section>
        <Section title="Average likes by note length" right={<span className="text-[11px] text-[#9ca3af]">* Eden’s 600–1,199 “dead zone”</span>}>
          <div className="h-[220px]"><ResponsiveContainer><BarChart data={A.byBucket}><CartesianGrid stroke="#eef0f3" vertical={false} /><XAxis dataKey="name" tick={{ fontSize: 10 }} /><YAxis tick={{ fontSize: 11 }} width={30} /><Tooltip /><Bar dataKey="avg" name="Avg likes" fill={BLUE} /></BarChart></ResponsiveContainer></div>
        </Section>
        <Section title="Average likes by posting hour (ET)">
          <div className="h-[220px]"><ResponsiveContainer><BarChart data={A.byHour}><CartesianGrid stroke="#eef0f3" vertical={false} /><XAxis dataKey="name" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} width={30} /><Tooltip /><Bar dataKey="avg" name="Avg likes" fill={NAVY} /></BarChart></ResponsiveContainer></div>
        </Section>
        <Section title="Subscribers over time">
          <div className="h-[220px]"><ResponsiveContainer><LineChart data={history}><CartesianGrid stroke="#eef0f3" vertical={false} /><XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(d: string) => d.slice(5)} /><YAxis tick={{ fontSize: 11 }} width={36} /><Tooltip /><Line dataKey="subs" name="Subscribers" stroke={NAVY} strokeWidth={2} /><Line dataKey="followers" name="Followers" stroke={GREY} /></LineChart></ResponsiveContainer></div>
          <div className="text-[11.5px] text-[#6b7280]">Substack has no public history, so each sync records a point. Open this tab daily.</div>
        </Section>
      </div>
      <Section title="Your best notes" right={<span className="text-[12px] text-[#6b7280]">Image notes avg {A.imgLift[0].toFixed(1)}♥ vs text {A.imgLift[1].toFixed(1)}♥</span>}>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {A.top.map((n) => <a key={n.id} href={n.url} target="_blank" rel="noreferrer" className="rounded-lg border border-[#e5e7eb] p-3 text-[12.5px] hover:border-[#2f6fde]"><div className="mb-1 text-[11.5px] text-[#6b7280]">{n.likes}♥ {n.restacks}↻ {n.replies}💬 · {new Date(n.date).toLocaleDateString()} · Human {lint(n.body).score}</div><div className="line-clamp-5 whitespace-pre-wrap">{n.body}</div></a>)}
        </div>
      </Section>
      <Section title="Articles">
        <table className="w-full text-[12.5px]"><thead><tr className="text-left text-[#6b7280]"><th className="py-1">Title</th><th>Date</th><th className="text-right">Words</th><th className="text-right">Likes</th><th className="text-right">Restacks</th><th className="text-right">Comments</th></tr></thead>
          <tbody>{(sync?.posts ?? []).map((a) => <tr key={a.id} className="border-t border-[#f1f5f9]"><td className="py-1.5"><a href={a.url} target="_blank" rel="noreferrer" className="text-[#0c1b38] hover:underline">{a.title}</a></td><td>{a.date.slice(0, 10)}</td><td className="text-right">{a.words.toLocaleString()}</td><td className="text-right">{a.likes}</td><td className="text-right">{a.restacks}</td><td className="text-right">{a.comments}</td></tr>)}</tbody></table>
      </Section>
    </div>
  );

  const [libFilter, setLibFilter] = useState<"all" | Draft["status"]>("all");
  const libraryView = (
    <div className="space-y-4">
      <Section title="Library" right={<div className="flex gap-1 rounded-lg bg-[#f3f4f6] p-0.5">{(["all", "draft", "queued", "posted"] as const).map((s) => <button key={s} onClick={() => setLibFilter(s)} className={`rounded-md px-2.5 py-1 text-[12px] capitalize ${libFilter === s ? "bg-white font-medium shadow-sm" : "text-[#6b7280]"}`}>{s} ({s === "all" ? drafts.length : drafts.filter((d) => d.status === s).length})</button>)}</div>}>
        {busy.startsWith("gen-") && <Spinner text="Writing…" />}
        <div className="text-[12px] text-[#6b7280]">{kept.length} approved notes and {rejected.length} rejected notes are teaching the generator your voice. <button className="text-[#2f6fde] underline" onClick={() => { setKept([]); setRejected([]); }}>Reset learning</button></div>
      </Section>
      <div className="grid gap-3 xl:grid-cols-2">{renderDrafts(drafts.filter((d) => libFilter === "all" || d.status === libFilter).slice(0, 60))}</div>
    </div>
  );

  const contextView = (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Your Substack" right={<button className={btnGhost} disabled={!!busy} onClick={doSync}>{busy === "sync" ? "Syncing…" : "Sync now"}</button>}>
          <div className="flex items-center gap-3">
            {p?.photo && <img src={p.photo} alt="" className="h-12 w-12 rounded-full object-cover" />}
            <div className="text-[13px]"><div className="font-semibold text-[#0c1b38]">{p?.name ?? "—"} <span className="font-normal text-[#9ca3af]">@{f.handle}</span></div><div className="text-[#6b7280]">“{p?.bio}”</div>
              <div className="text-[11.5px] text-[#9ca3af]">{sync ? `${sync.notes.length} notes · ${sync.posts.length} articles · synced ${new Date(sync.at).toLocaleString()}` : "Not synced"}</div></div>
          </div>
          <div className="mt-3"><div className={lbl}>Substack handle</div><input value={f.handle} onChange={(e) => set("handle", e.target.value)} className={`${inp} mt-1`} /></div>
        </Section>
        <Section title="Voice fingerprint" right={<button className={btnPrimary} disabled={!sync || !!busy} onClick={() => run("voice", async () => { const r = await api<{ voice: Voice; usage: Usage }>({ action: "voice", ctx }); addUsage([r.usage]); setVoice({ ...r.voice, at: new Date().toISOString() }); })}>{voice ? "Rebuild" : "Build from my writing"}</button>}>
          {busy === "voice" && <Spinner text="Reading every article and note…" />}
          {voice ? (
            <div className="space-y-2 text-[12.5px]">
              <p className="leading-relaxed">{voice.summary}</p>
              <div><span className="font-semibold">Signature moves:</span> {voice.signatureMoves.join(" · ")}</div>
              <div><span className="font-semibold">Phrases you use:</span> <span className="text-[#475569]">{voice.phrases.map((x) => `“${x}”`).join("  ")}</span></div>
              <div><span className="font-semibold">Strengths:</span> {voice.strengths.join(" · ")}</div>
              <div><span className="font-semibold text-[#b45309]">Gaps:</span> {voice.gaps.join(" · ")}</div>
            </div>
          ) : <div className="text-[12.5px] text-[#6b7280]">Analyses your articles and notes so the generator writes like you. Rebuild after every few articles.</div>}
        </Section>
      </div>
      {voice && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Section title="Positioning">
            <div className="space-y-2 text-[12.5px]">
              <div className="rounded-md bg-[#f8fafc] p-2.5 text-[13.5px] font-medium text-[#0c1b38]">{voice.positioning.oneLiner}</div>
              <div><span className="font-semibold">Reader:</span> {voice.positioning.audience}</div>
              <div><span className="font-semibold">Why follow:</span> {voice.positioning.whyFollow}</div>
              <div className={lbl}>Bio rewrites (current: “{p?.bio}”)</div>
              {voice.positioning.bioOptions.map((b) => <div key={b} className="flex items-center gap-2"><span className="flex-1 rounded border border-[#e5e7eb] px-2 py-1">{b}</span><button className={btnTiny} onClick={() => navigator.clipboard.writeText(b)}>Copy</button></div>)}
              <div className={lbl}>Publication tagline options</div>
              {voice.positioning.pubTaglines.map((b) => <div key={b} className="flex items-center gap-2"><span className="flex-1 rounded border border-[#e5e7eb] px-2 py-1">{b}</span><button className={btnTiny} onClick={() => navigator.clipboard.writeText(b)}>Copy</button></div>)}
              <button className={btnTiny} onClick={() => set("positioning", voice.positioning.oneLiner)}>Use one-liner as my positioning</button>
            </div>
          </Section>
          <Section title="Profile audit">
            <div className="space-y-1.5 text-[12.5px]">{voice.audit.map((a) => <div key={a.item} className="flex gap-2"><span className={`mt-0.5 h-fit rounded px-1.5 text-[10.5px] font-semibold uppercase ${a.verdict === "good" ? "bg-[#ecfdf5] text-[#047857]" : "bg-[#fffbeb] text-[#b45309]"}`}>{a.verdict}</span><div><span className="font-medium">{a.item}:</span> {a.advice}</div></div>)}</div>
          </Section>
        </div>
      )}
      <Section title="Context the generator uses">
        <div className="grid gap-3 lg:grid-cols-2">
          {([["positioning", "Positioning", 3], ["audience", "Target reader", 2], ["pillars", "Content pillars", 3], ["upcoming", "Upcoming article / current project", 3], ["avoid", "Never write about", 2]] as const).map(([k, t, rows]) => (
            <div key={k}><div className={lbl}>{t}</div><textarea rows={rows} value={f[k]} onChange={(e) => set(k, e.target.value)} className={`${inp} mt-1`} /></div>
          ))}
          <div className="lg:col-span-2"><div className={lbl}>LinkedIn profile</div>
            <div className="mb-1 mt-0.5 text-[11.5px] text-[#6b7280]">LinkedIn blocks automated reading. Open your profile, select all (⌘A), copy and paste it here (headline, about, experience, education, posts). It feeds credibility details into notes and the strategy, and nothing beyond it gets made up.</div>
            <textarea rows={6} value={f.linkedin} onChange={(e) => set("linkedin", e.target.value)} placeholder="Paste your LinkedIn profile text…" className={inp} /></div>
        </div>
      </Section>
    </div>
  );

  const fmtDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
  const launchView = (
    <div className="space-y-4">
      {LAUNCHES.map((pl) => {
        const ns = drafts.filter((d) => d.origin === `Launch: ${pl.id}`);
        const days = [...new Set(ns.map((d) => d.day ?? ""))].sort();
        const posted = ns.filter((d) => d.status === "posted").length, td = dayKey();
        return (
          <div key={pl.id} className="space-y-4">
            <section className={`${card} p-5`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className={lbl}>Launch campaign · published {fmtDay(pl.published)}</div>
                  <a href={pl.url} target="_blank" rel="noreferrer" className="mt-1 block text-[17px] font-semibold text-[#0c1b38] hover:underline">{pl.title} ↗</a>
                  <div className="mt-1 text-[12.5px] text-[#6b7280]">{ns.length} notes over {days.length} days · {posted} posted · each paired with a Substack Studio figure (live data, Notes format)</div>
                </div>
                <div className="w-48"><div className="h-2 overflow-hidden rounded-full bg-[#f1f5f9]"><div className="h-full bg-[#0c1b38]" style={{ width: `${ns.length ? (posted / ns.length) * 100 : 0}%` }} /></div><div className="mt-1 text-right text-[11px] text-[#6b7280]">{posted}/{ns.length} posted</div></div>
              </div>
              <div className="mt-3 grid gap-2 text-[12px] leading-relaxed text-[#374151] md:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-lg bg-[#f8fafc] p-2.5"><b>Two link notes, not five.</b> The launch note and Monday’s pie-chart note carry the article card; Thursday’s points to the free tool. Everything else stands alone, so the algorithm keeps showing it.</div>
                <div className="rounded-lg bg-[#f8fafc] p-2.5"><b>Lengths are deliberate.</b> Short (under 280 chars) or long (1,200+). Nothing sits in the 600–1,199 dead zone, where breakout rates are lowest.</div>
                <div className="rounded-lg bg-[#f8fafc] p-2.5"><b>One figure per note.</b> Click “1 · Copy & post”, paste the text, then “2 · Copy chart” and paste the image under it. Figures use the large Notes type, so they read at feed width.</div>
                <div className="rounded-lg bg-[#f8fafc] p-2.5"><b>Stay for 30 minutes.</b> Reply to every comment in the first half hour, and run your Daily 20 replies the same morning. Replies are what push a note beyond your followers.</div>
              </div>
            </section>
            {days.map((d) => {
              const list = ns.filter((x) => (x.day ?? "") === d);
              return (
                <div key={d}>
                  <div className="mb-2 flex items-center gap-2">
                    <div className={`rounded-md px-2 py-0.5 text-[12px] font-semibold ${d === td ? "bg-[#0c1b38] text-white" : d < td ? "bg-[#f1f5f9] text-[#6b7280]" : "bg-[#eef2ff] text-[#1e3a8a]"}`}>{d === td ? "Today" : fmtDay(d)}</div>
                    <span className="text-[12px] text-[#6b7280]">{d === td ? fmtDay(d) : ""} {list.filter((x) => x.status === "posted").length}/{list.length} posted</span>
                  </div>
                  <div className="grid gap-3 xl:grid-cols-2">{renderDrafts(list)}</div>
                </div>
              );
            })}
            {!ns.length && <div className={`${card} p-6 text-[13px] text-[#6b7280]`}>All notes from this campaign were removed.</div>}
          </div>
        );
      })}
    </div>
  );

  const body = { launch: launchView, today, document: documentView, ideas: ideasView, strategy: strategyView, peers: peersView, analytics: analyticsView, library: libraryView, context: contextView }[view];

  return (
    <div className="grid gap-5 lg:grid-cols-[210px_1fr]">
      <aside className="space-y-1">
        {VIEWS.map((v) => (
          <button key={v.id} onClick={() => setView(v.id)} className={`block w-full rounded-lg px-3 py-2 text-left ${view === v.id ? "bg-[#0c1b38] text-white" : "text-[#0c1b38] hover:bg-[#f3f4f6]"}`}>
            <div className="text-[13px] font-medium">{v.label}{v.id === "library" && drafts.length ? <span className="ml-1 opacity-60">{drafts.filter((d) => d.status !== "posted").length}</span> : null}</div>
            <div className={`text-[11px] ${view === v.id ? "text-white/60" : "text-[#9ca3af]"}`}>{v.hint}</div>
          </button>
        ))}
        <div className="mt-4 space-y-1 border-t border-[#e5e7eb] px-3 pt-3 text-[11px] text-[#9ca3af]">
          <div>{sync ? `Synced ${new Date(sync.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "Not synced"} · <button className="text-[#2f6fde]" disabled={!!busy} onClick={doSync}>sync</button></div>
          <div>Voice: {voice ? `built ${voice.at.slice(5, 10)}` : "not built"}</div>
          <div>Peers: {peers.length} · playbook {playbook ? "✓" : "—"}</div>
          <div>AI spend: ${spent.toFixed(2)}</div>
        </div>
      </aside>
      <main className="min-w-0">
        {Header}
        {err && <div className="mb-3"><Err msg={err} onClose={() => setErr("")} /></div>}
        {busy === "sync" && <div className="mb-3"><Spinner text="Syncing your Substack (profile, notes, articles)…" /></div>}
        {body}
      </main>
    </div>
  );
}
