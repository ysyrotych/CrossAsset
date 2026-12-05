"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import InstitutionalChart from "@/components/graphs/InstitutionalChart";
import ExcelChart, { type ExcelDesign, type ExcelType } from "@/components/graphs/ExcelChart";
import FlowDiagram, { type FlowEditor, type FlowLabelMode, type FlowSel } from "@/components/graphs/FlowDiagram";
import { arrange, layoutFlow, type Positions } from "@/lib/graphs/layout";
import { EXCEL_COLOR_MODES, EXCEL_LOOKS, EXCEL_THEMES, STYLES, excelPalette, type ExcelColorMode } from "@/lib/graphs/styles";
import SubstackStudio from "@/components/substack/SubstackStudio";
import NotesGenerator from "@/components/substack/NotesGenerator";
import FreeformStudio from "@/components/graphs/FreeformStudio";
import type { FreeSpec } from "@/lib/graphs/freeform-types";
import { copyPNG, exportAnalysisCode, exportAnalysisCSV, exportAnalysisXLSX, exportCSV, exportFlowJSON, exportPNG, exportPython, exportSVG, exportXLSX } from "@/lib/graphs/exporters";
import type {
  Branding, BuiltChart, ChartConfig, ChartElement, ChartType, Commentary, CustomDataset, FlowEdge, FlowKind, FlowNode, FlowSpec, HouseStyle, Point, Proposal, Range, SeriesDef, Transform,
} from "@/lib/graphs/types";

// ── Shared bits ──────────────────────────────────────────────────────────────

interface Usage { model: string; input: number; output: number; usd: number }
type Tab = "studio" | "excel" | "flows" | "substack" | "notes";
interface ChatMsg { role: "user" | "ai"; text: string; answer?: string; changes?: string[]; warnings?: string[]; edited?: boolean }

const RANGES: Range[] = ["6M", "1Y", "2Y", "3Y", "5Y", "10Y", "20Y", "MAX"];
const TRANSFORMS: { id: Transform; label: string }[] = [
  { id: "level", label: "Level" }, { id: "rebase100", label: "Rebased = 100" }, { id: "pct_from_start", label: "% change" },
  { id: "yoy", label: "YoY" }, { id: "drawdown", label: "Drawdown" }, { id: "zscore", label: "Z-score vs history" },
];
const CHART_TYPES: { id: ChartType; label: string }[] = [
  { id: "line", label: "Line" }, { id: "area", label: "Area" }, { id: "bar", label: "Bar" }, { id: "combo", label: "Combo" },
  { id: "scatter", label: "Scatter" }, { id: "snapshot", label: "Ranking" }, { id: "seasonal", label: "Seasonality" }, { id: "analog", label: "Event study" },
];
const EXAMPLES = [
  "S&P 500 vs European stocks over the last 10 years in dollar terms",
  "Is the yield curve still signalling a recession?",
  "How have high-yield spreads behaved vs the VIX since 2020?",
  "Which major equity markets did best this year?",
  "Gold vs real yields — has the relationship broken?",
  "Semiconductors vs software performance since ChatGPT",
  "What do stocks do after the Fed's first rate cut?",
  "Is this a normal year for the S&P 500?",
  "Has the stock–bond correlation flipped?",
];

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j as T;
}

function useLocal<T>(key: string, init: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(init);
  // Hydrate from localStorage after mount (server render has no storage).
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { try { const s = localStorage.getItem(key); if (s) setV(JSON.parse(s)); } catch { /* ignore */ } }, [key]);
  return [v, (nv: T) => { setV(nv); try { localStorage.setItem(key, JSON.stringify(nv)); } catch { /* ignore */ } }];
}

const card = "bg-white border border-[#e5e7eb] rounded-xl";
const label = "text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6b7280]";
const btn = "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 h-8 text-[13px] font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed";
const btnPrimary = `${btn} bg-[#0c1b38] text-white hover:bg-[#1a2d55]`;
const btnGhost = `${btn} border border-[#e5e7eb] bg-white text-[#0c1b38] hover:bg-[#f3f4f6]`;

function Seg<T extends string>({ value, options, onChange, size = "sm" }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; size?: "sm" | "xs" }) {
  return (
    <div className="inline-flex rounded-lg bg-[#f3f4f6] p-0.5">
      {options.map((o) => (
        <button key={o.id} onClick={() => onChange(o.id)}
          className={`${size === "xs" ? "px-2 h-6 text-[11.5px]" : "px-2.5 h-7 text-[12.5px]"} rounded-md font-medium transition-all ${value === o.id ? "bg-white text-[#0c1b38] shadow-sm" : "text-[#6b7280] hover:text-[#0c1b38]"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Toggle({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <button onClick={() => onChange(!on)} className="inline-flex items-center gap-2 text-[12.5px] text-[#374151]">
      <span className={`relative h-4 w-7 rounded-full transition-colors ${on ? "bg-[#2f6fde]" : "bg-[#d1d5db]"}`}>
        <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${on ? "left-3.5" : "left-0.5"}`} />
      </span>
      {children}
    </button>
  );
}

function Spinner({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-2.5 text-[13px] text-[#4b5563]">
      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#2f6fde] border-t-transparent" />{text}
    </div>
  );
}

function ErrorBox({ msg, onClose }: { msg: string; onClose?: () => void }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[13px] text-[#991b1b]">
      <span>{msg}</span>{onClose && <button onClick={onClose} className="text-[#991b1b]/60 hover:text-[#991b1b]">✕</button>}
    </div>
  );
}

function Sparkline({ series, colors }: { series: Proposal["preview"]; colors: string[] }) {
  const all = series.flatMap((s) => s.points);
  if (!all.length) return null;
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const W = 260, H = 70;
  const px = (x: number) => ((x - x0) / (x1 - x0 || 1)) * W, py = (y: number) => H - 4 - ((y - y0) / (y1 - y0 || 1)) * (H - 8);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[70px] w-full" preserveAspectRatio="none">
      {series.map((s, i) => (
        <polyline key={s.id} fill="none" stroke={colors[i % colors.length]} strokeWidth={1.8} vectorEffect="non-scaling-stroke"
          points={s.points.map((p) => `${px(p[0])},${py(p[1])}`).join(" ")} />
      ))}
    </svg>
  );
}

function UsageNote({ usage }: { usage: Usage[] }) {
  if (!usage.length) return null;
  const usd = usage.reduce((a, u) => a + u.usd, 0);
  const models = [...new Set(usage.map((u) => u.model.replace("claude-", "").replace(/-(\d)-(\d)$/, " $1.$2")))].join(" + ");
  return <span className="text-[11px] text-[#9ca3af]">AI cost this session: ${usd.toFixed(4)} · {models}</span>;
}

// ── CSV upload ───────────────────────────────────────────────────────────────

function parseCSV(text: string, fileName: string): CustomDataset[] {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 3) throw new Error("CSV needs a header row and at least two data rows.");
  const sep = lines[0].includes(";") && !lines[0].includes(",") ? ";" : lines[0].includes("\t") ? "\t" : ",";
  const split = (l: string) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, ""));
  const head = split(lines[0]);
  const rows = lines.slice(1).map(split);
  const toT = (s: string) => {
    if (/^\d{4}-\d{2}(-\d{2})?$/.test(s)) return Date.parse(`${s.length === 7 ? `${s}-01` : s}T00:00:00Z`);
    if (/^\d{4}$/.test(s)) return Date.UTC(+s, 11, 31);
    const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (m) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return Date.UTC(y, +m[1] - 1, +m[2]); }
    const t = Date.parse(s); return isNaN(t) ? NaN : Date.UTC(new Date(t).getFullYear(), new Date(t).getMonth(), new Date(t).getDate());
  };
  if (rows.filter((r) => isFinite(toT(r[0]))).length < rows.length * 0.8) throw new Error("First column must be dates (e.g. 2024-01-31).");
  const base = fileName.replace(/\.[^.]+$/, "");
  return head.slice(1).map((h, j) => {
    const points: Point[] = rows.map((r) => ({ t: toT(r[0]), v: parseFloat((r[j + 1] ?? "").replace(/[,%$]/g, "")) }))
      .filter((p) => isFinite(p.t) && isFinite(p.v)).sort((a, b) => a.t - b.t);
    return { name: head.length > 2 ? `${base}: ${h || `col${j + 1}`}` : h || base, points, unit: /%/.test(h) ? "%" : "value" };
  }).filter((d) => d.points.length >= 2);
}

function CsvUpload({ datasets, onChange }: { datasets: CustomDataset[]; onChange: (d: CustomDataset[]) => void }) {
  const [err, setErr] = useState("");
  return (
    <div>
      <label className={`${btnGhost} cursor-pointer w-full`}>
        <input type="file" accept=".csv,.tsv,.txt" className="hidden" onChange={async (e) => {
          const f = e.target.files?.[0]; if (!f) return;
          try { const ds = parseCSV(await f.text(), f.name); onChange([...datasets.filter((d) => !ds.some((n) => n.name === d.name)), ...ds]); setErr(""); }
          catch (x) { setErr(x instanceof Error ? x.message : String(x)); }
          e.target.value = "";
        }} />
        ⬆ Upload CSV (date, value…)
      </label>
      {err && <div className="mt-1.5 text-[12px] text-[#b91c1c]">{err}</div>}
      {datasets.map((d) => (
        <div key={d.name} className="mt-1.5 flex items-center justify-between rounded-md bg-[#f6f8fb] px-2 py-1 text-[12px]">
          <span className="truncate text-[#0c1b38]">{d.name} <span className="text-[#9ca3af]">· {d.points.length} pts</span></span>
          <button onClick={() => onChange(datasets.filter((x) => x.name !== d.name))} className="text-[#9ca3af] hover:text-[#b91c1c]">✕</button>
        </div>
      ))}
    </div>
  );
}

// ── Series search (used by Excel tab and the manual "add series" control) ────

interface Hit { source: SeriesDef["source"]; code: string; label: string; detail: string }

function SeriesSearch({ onPick, custom }: { onPick: (h: Hit) => void; custom: CustomDataset[] }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) return;
    const id = setTimeout(async () => {
      setBusy(true);
      try {
        const r = await fetch(`/api/graphs/search?q=${encodeURIComponent(q)}`).then((x) => x.json()) as { results: Hit[] };
        const own = custom.filter((d) => d.name.toLowerCase().includes(q.toLowerCase())).map((d) => ({ source: "Custom" as const, code: d.name, label: d.name, detail: "Your upload" }));
        setHits([...own, ...r.results]);
      } finally { setBusy(false); }
    }, 250);
    return () => clearTimeout(id);
  }, [q, custom]);
  return (
    <div className="relative">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: STOXX 600, 10Y yield, copper, NVDA…"
        className="h-9 w-full rounded-lg border border-[#e5e7eb] bg-white px-3 text-[13px] outline-none focus:border-[#2f6fde] focus:ring-2 focus:ring-[#2f6fde]/15" />
      {busy && <span className="absolute right-3 top-2.5 h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#2f6fde] border-t-transparent" />}
      {q.trim().length >= 2 && hits.length > 0 && (
        <div className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-[#e5e7eb] bg-white shadow-lg">
          {hits.map((h) => (
            <button key={`${h.source}:${h.code}`} onClick={() => { onPick(h); setQ(""); setHits([]); }}
              className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-[#f6f8fb]">
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium text-[#0c1b38]">{h.label}</span>
                <span className="block truncate text-[11px] text-[#9ca3af]">{h.detail}</span>
              </span>
              <span className="shrink-0 rounded bg-[#f3f4f6] px-1.5 py-0.5 font-mono text-[10.5px] text-[#4b5563]">{h.source} · {h.code}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Axis limits: blank = auto; committed on blur/Enter so typing "-3" doesn't redraw at "-" ──
function AxisLimits({ label: name, min, max, onChange }: { label: string; min?: number | null; max?: number | null; onChange: (min: number | null, max: number | null) => void }) {
  const [lo, setLo] = useState(min == null ? "" : String(min));
  const [hi, setHi] = useState(max == null ? "" : String(max));
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setLo(min == null ? "" : String(min)); setHi(max == null ? "" : String(max)); }, [min, max]);
  const commit = () => {
    const a = lo.trim() === "" || isNaN(+lo) ? null : +lo, b = hi.trim() === "" || isNaN(+hi) ? null : +hi;
    if (a != null && b != null && a >= b) return;
    if (a !== (min ?? null) || b !== (max ?? null)) onChange(a, b);
  };
  const f = "h-7 w-14 rounded-md border border-[#e5e7eb] px-1.5 text-[12px] tabular-nums outline-none focus:border-[#2f6fde]";
  return (
    <span className="inline-flex items-center gap-1 text-[12px] text-[#6b7280]" title="Leave blank for automatic. Use the axis units, e.g. -30 for −30%.">
      {name}
      <input className={f} value={lo} placeholder="auto" onChange={(e) => setLo(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />
      <span>to</span>
      <input className={f} value={hi} placeholder="auto" onChange={(e) => setHi(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />
      {(min != null || max != null) && <button onClick={() => onChange(null, null)} className="text-[11px] text-[#2f6fde] hover:underline">auto</button>}
    </span>
  );
}

// ── "Add to chart" — reference lines, events, shading, notes, overlays, series ──

type AddKind = "series" | "derived" | "hline" | "vline" | "shade" | "note" | "callout" | "ma" | "trend" | "avg";
const ADD_KINDS: { id: AddKind; label: string; time?: boolean; hint: string }[] = [
  { id: "series", label: "Series", hint: "Fetch another index, stock, rate or your upload" },
  { id: "derived", label: "Ratio / spread", hint: "Relative performance or a spread between two lines" },
  { id: "hline", label: "Level line", hint: "Target, threshold or consensus level" },
  { id: "avg", label: "Average line", hint: "Period mean of a series, labelled" },
  { id: "vline", label: "Event line", time: true, hint: "Vertical marker — Fed cut, earnings, election" },
  { id: "shade", label: "Shaded period", time: true, hint: "Estimates / forecast window, QE, a regime" },
  { id: "callout", label: "Point callout", time: true, hint: "Dot + label on the line at a date" },
  { id: "ma", label: "Moving average", time: true, hint: "Trailing mean over N months, dashed" },
  { id: "trend", label: "Trend line", time: true, hint: "Least-squares trend over the window" },
  { id: "note", label: "Text note", hint: "Boxed comment you can drag anywhere" },
];

function AddToChart({ built, custom, elements, setElements, onAddSeries, onAddDerived, onAddCallout, busy }: {
  built: BuiltChart; custom: CustomDataset[]; elements: ChartElement[]; setElements: (e: ChartElement[]) => void;
  onAddSeries: (h: Hit, axis: "left" | "right") => void; onAddDerived: (op: "ratio" | "spread", a: string, b: string) => void;
  onAddCallout: (date: string, label: string) => void; busy: boolean;
}) {
  const [open, setOpen] = useState<AddKind | null>(null);
  const isTime = (built.xKind ?? "time") === "time" && !["snapshot", "scatter"].includes(built.config.chartType);
  const series = built.series.filter((s) => s.points.length && !built.config.series.find((d) => d.id === s.id)?.hidden);
  const lastDate = built.rows.length ? new Date(built.rows.at(-1)!.t as number).toISOString().slice(0, 10) : "";
  const firstDate = built.rows.length ? new Date(built.rows[0].t as number).toISOString().slice(0, 10) : "";
  const lastVal = (() => { const s = series[0]; if (!s) return 0; for (let i = built.rows.length - 1; i >= 0; i--) if (built.rows[i][s.id] != null) return +(built.rows[i][s.id] as number).toFixed(2); return 0; })();
  const [f, setF] = useState({ label: "", y: "", axis: "left" as "left" | "right", date: "", from: "", to: "", text: "", series: "", b: "", months: 12, op: "ratio" as "ratio" | "spread" });
  const id = () => `e${Date.now().toString(36)}`;
  const add = (e: ChartElement) => { setElements([...elements, e]); setOpen(null); setF({ ...f, label: "", text: "" }); };
  const sid = f.series || series[0]?.id || "";
  const describe = (e: ChartElement) => {
    const nm = (x: string) => series.find((s) => s.id === x)?.label ?? x;
    switch (e.kind) {
      case "hline": return `Level ${e.y}${e.label ? ` · ${e.label}` : ""}`;
      case "vline": return `Event ${e.date}${e.label ? ` · ${e.label}` : ""}`;
      case "shade": return `Shade ${e.from} → ${e.to}${e.label ? ` · ${e.label}` : ""}`;
      case "note": return `Note · ${e.text.slice(0, 30)}`;
      case "ma": return `${e.months}m MA · ${nm(e.series)}`;
      case "trend": return `Trend · ${nm(e.series)}`;
      case "avg": return `Average · ${nm(e.series)}`;
    }
  };
  const sel = (v: string, on: (v: string) => void) => (
    <select value={v} onChange={(e) => on(e.target.value)} className="h-8 rounded-lg border border-[#e5e7eb] px-2 text-[12.5px]">
      {series.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
    </select>
  );
  const field = "h-8 rounded-lg border border-[#e5e7eb] px-2 text-[12.5px] outline-none focus:border-[#2f6fde]";

  return (
    <div className={`${card} px-4 py-3`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={`${label} mr-1`}>Add to chart</span>
        {ADD_KINDS.filter((k) => (!k.time || isTime) && (!built.analysis || k.id === "note")).map((k) => (
          <button key={k.id} title={k.hint} onClick={() => setOpen(open === k.id ? null : k.id)} disabled={busy && (k.id === "series" || k.id === "derived")}
            className={`h-7 rounded-full border px-2.5 text-[12px] disabled:opacity-40 ${open === k.id ? "border-[#2f6fde] bg-[#eef3fc] text-[#173a7a]" : "border-[#e5e7eb] text-[#374151] hover:border-[#2f6fde]"}`}>＋ {k.label}</button>
        ))}
      </div>
      {open && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-[#f6f8fb] p-2.5">
          <span className="text-[11.5px] text-[#6b7280]">{ADD_KINDS.find((k) => k.id === open)?.hint}</span>
          {open === "series" && (
            <div className="flex w-full items-center gap-2">
              <div className="flex-1"><SeriesSearch custom={custom} onPick={(h) => { onAddSeries(h, f.axis); setOpen(null); }} /></div>
              <Seg size="xs" value={f.axis} options={[{ id: "left", label: "Left axis" }, { id: "right", label: "Right axis" }]} onChange={(axis) => setF({ ...f, axis })} />
            </div>
          )}
          {open === "derived" && (<>
            {sel(sid, (v) => setF({ ...f, series: v }))}
            <Seg size="xs" value={f.op} options={[{ id: "ratio", label: "÷ ratio" }, { id: "spread", label: "− spread" }]} onChange={(op) => setF({ ...f, op })} />
            {sel(f.b || series[1]?.id || "", (v) => setF({ ...f, b: v }))}
            <button className={btnPrimary} disabled={series.length < 2} onClick={() => { onAddDerived(f.op, sid, f.b || series.find((s) => s.id !== sid)?.id || ""); setOpen(null); }}>Add</button>
          </>)}
          {open === "hline" && (<>
            <input className={`${field} w-24`} type="number" placeholder={String(lastVal)} value={f.y} onChange={(e) => setF({ ...f, y: e.target.value })} />
            <input className={`${field} flex-1`} placeholder="Label, e.g. Fed target 2%" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} />
            {series.some((s) => s.axis === "right") && <Seg size="xs" value={f.axis} options={[{ id: "left", label: "LHS" }, { id: "right", label: "RHS" }]} onChange={(axis) => setF({ ...f, axis })} />}
            <button className={btnPrimary} onClick={() => add({ id: id(), kind: "hline", y: f.y === "" ? lastVal : +f.y, label: f.label, axis: f.axis })}>Add</button>
          </>)}
          {(open === "vline" || open === "callout") && (<>
            <input className={field} type="date" min={firstDate} max={lastDate} value={f.date || lastDate} onChange={(e) => setF({ ...f, date: e.target.value })} />
            <input className={`${field} flex-1`} placeholder={open === "vline" ? "Label, e.g. First Fed cut" : "Label, e.g. Trough"} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} />
            <button className={btnPrimary} onClick={() => {
              if (open === "vline") add({ id: id(), kind: "vline", date: f.date || lastDate, label: f.label });
              else { onAddCallout(f.date || lastDate, f.label || "Note"); setOpen(null); }
            }}>Add</button>
          </>)}
          {open === "shade" && (<>
            <input className={field} type="date" min={firstDate} max={lastDate} value={f.from || firstDate} onChange={(e) => setF({ ...f, from: e.target.value })} />
            <span className="text-[12px] text-[#6b7280]">to</span>
            <input className={field} type="date" min={firstDate} max={lastDate} value={f.to || lastDate} onChange={(e) => setF({ ...f, to: e.target.value })} />
            <input className={`${field} flex-1`} placeholder="Label, e.g. Estimates / QE2" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} />
            <button className={btnPrimary} onClick={() => add({ id: id(), kind: "shade", from: f.from || firstDate, to: f.to || lastDate, label: f.label })}>Add</button>
          </>)}
          {(open === "ma" || open === "trend" || open === "avg") && (<>
            {sel(sid, (v) => setF({ ...f, series: v }))}
            {open === "ma" && <select className={field} value={f.months} onChange={(e) => setF({ ...f, months: +e.target.value })}>
              {[3, 6, 12, 24, 36, 60, 120].map((m) => <option key={m} value={m}>{m >= 12 ? `${m / 12}-year` : `${m}-month`}</option>)}
            </select>}
            <button className={btnPrimary} onClick={() => add(open === "ma" ? { id: id(), kind: "ma", series: sid, months: f.months } : open === "trend" ? { id: id(), kind: "trend", series: sid } : { id: id(), kind: "avg", series: sid })}>Add</button>
          </>)}
          {open === "note" && (<>
            <input className={`${field} flex-1`} placeholder="e.g. Spread has never been this wide outside a recession" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} />
            <button className={btnPrimary} disabled={!f.text.trim()} onClick={() => add({ id: id(), kind: "note", text: f.text.trim(), x: 0.06, y: 0.06 })}>Add</button>
          </>)}
        </div>
      )}
      {(elements.length > 0 || built.config.annotations.length > 0) && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {elements.map((e) => (
            <span key={e.id} className="inline-flex items-center gap-1.5 rounded-md bg-[#f3f4f6] px-2 py-0.5 text-[11.5px] text-[#374151]">
              {describe(e)}<button onClick={() => setElements(elements.filter((x) => x.id !== e.id))} className="text-[#9ca3af] hover:text-[#b91c1c]">✕</button>
            </span>
          ))}
          {elements.some((e) => e.kind === "note") && <span className="text-[11px] text-[#9ca3af]">Drag notes on the chart to place them.</span>}
        </div>
      )}
    </div>
  );
}

// ── TAB 1: AI Chart Studio ───────────────────────────────────────────────────

function Studio({ branding, styleId, setStyleId, custom, setCustom, addUsage, seed }: {
  branding: Branding; styleId: HouseStyle; setStyleId: (s: HouseStyle) => void;
  custom: CustomDataset[]; setCustom: (d: CustomDataset[]) => void; addUsage: (u: Usage[]) => void;
  seed?: { idea: string; n: number } | null;
}) {
  const [idea, setIdea] = useState("");
  const [customOnly, setCustomOnly] = useState(false);
  const [stage, setStage] = useState<"idle" | "planning" | "proposals" | "building" | "chart">("idle");
  const [thesis, setThesis] = useState("");
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [built, setBuilt] = useState<BuiltChart | null>(null);
  const [commentary, setCommentary] = useState<Commentary | null>(null);
  const [headline, setHeadline] = useState("");
  const [editingTitle, setEditingTitle] = useState(false);
  const [exhibitNo, setExhibitNo] = useState(1);
  const [showNo, setShowNo] = useState(true);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [undoStack, setUndoStack] = useState<{ built: BuiltChart; commentary: Commentary | null; headline: string }[]>([]);
  const [suggest, setSuggest] = useState<string[]>([]);
  const chatEnd = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = chatEnd.current; if (el) el.scrollTop = el.scrollHeight; }, [chat, busy]);
  const [msg, setMsg] = useState("");
  const [withTakeaways, setWithTakeaways] = useState(false);
  const [takeawaysSide, setTakeawaysSide] = useState(false);
  const [endLabelMode, setEndLabelMode] = useState<"value" | "name">("value");
  const [elements, setElements] = useState<ChartElement[]>([]);
  const [buildingAnalysis, setBuildingAnalysis] = useState(false);
  const exhibitRef = useRef<HTMLDivElement>(null);

  // A chart request handed over from another tab (Notes Generator) runs straight away.
  const lastSeed = useRef(0);
  useEffect(() => {
    if (seed && seed.n !== lastSeed.current) { lastSeed.current = seed.n; generate(seed.idea); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed]);

  async function generate(text = idea) {
    if (!text.trim()) return;
    setIdea(text); setErr(""); setStage("planning"); setBuilt(null); setCommentary(null); setChat([]); setUndoStack([]); setSuggest([]); setElements([]);
    try {
      const r = await post<{ thesis: string; proposals: Proposal[]; usage: Usage[] }>("/api/graphs/plan", { idea: text, custom, customOnly });
      setThesis(r.thesis); setProposals(r.proposals); addUsage(r.usage); setStage("proposals");
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setStage("idle"); }
  }

  async function choose(p: Proposal) {
    setErr(""); setStage("building"); setBuildingAnalysis(!!p.analysis);
    try {
      const r = p.analysis
        ? await post<{ built: BuiltChart; commentary: Commentary; usage: Usage[] }>("/api/graphs/analyze", { ...p.analysis, idea, custom })
        : await post<{ built: BuiltChart; commentary: Commentary; usage: Usage[] }>("/api/graphs/build", { config: p.config, custom, idea, analyze: true });
      setBuilt(r.built); setCommentary(r.commentary); setHeadline(r.commentary?.headline || p.config.title); addUsage(r.usage); setStage("chart");
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setStage("proposals"); }
  }

  // Free re-render for UI controls: no AI call, numbers recomputed server-side.
  const rebuild = useCallback(async (patch: Partial<ChartConfig>) => {
    if (!built) return;
    const config = { ...built.config, ...patch, options: { ...built.config.options, ...(patch.options ?? {}) } };
    const dataChanged = ["series", "derived", "range", "start", "transform", "currency", "chartType", "snapshotMetric"].some((k) => k in patch);
    if (dataChanged) config.annotations = [];
    setBusy("Updating chart…"); setErr("");
    try {
      const r = await post<{ built: BuiltChart }>("/api/graphs/build", { config, custom });
      setBuilt(r.built);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(""); }
  }, [built, custom]);

  async function rewrite() {
    if (!built) return;
    setBusy("Rewriting commentary…");
    try {
      const r = await post<{ built: BuiltChart; commentary: Commentary; usage: Usage[] }>("/api/graphs/build", { config: { ...built.config, annotations: [] }, custom, idea, analyze: true });
      setBuilt(r.built); setCommentary(r.commentary); setHeadline(r.commentary.headline); addUsage(r.usage);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(""); }
  }

  async function send(text = msg) {
    if (!built || !text.trim() || busy) return;
    const history = chat.map((m) => ({ role: m.role, text: [m.text, m.answer].filter(Boolean).join(" ") }));
    setChat((c) => [...c, { role: "user", text }]); setMsg(""); setBusy("Thinking…"); setErr("");
    const slow = setTimeout(() => setBusy((b) => (b === "Thinking…" ? "Thinking… (running Python on the data)" : b)), 12000);
    try {
      const r = await post<{ built: BuiltChart | null; commentary: Commentary | null; reply: string; answer: string; headline: string; changes: string[]; suggestions: string[]; warnings: string[]; usage: Usage[] }>(
        "/api/graphs/refine", { config: built.config, message: text, custom, idea, headline, commentary, history, analysisBuilt: built.analysis ? built : null });
      if (r.built) {
        setUndoStack((u) => [...u.slice(-19), { built, commentary, headline }]);
        setBuilt(r.built);
        if (r.commentary) { setCommentary(r.commentary); setHeadline(r.commentary.headline); }
      }
      if (r.headline) setHeadline(r.headline);
      addUsage(r.usage);
      setSuggest(r.suggestions);
      setChat((c) => [...c, { role: "ai", text: r.reply, answer: r.answer, changes: r.changes, warnings: r.warnings, edited: !!r.built }]);
    } catch (e) { setChat((c) => [...c, { role: "ai", text: `Couldn't do that: ${e instanceof Error ? e.message : e}` }]); }
    finally { clearTimeout(slow); setBusy(""); }
  }

  function undo() {
    const last = undoStack.at(-1);
    if (!last) return;
    setBuilt(last.built); setCommentary(last.commentary); setHeadline(last.headline);
    setUndoStack((u) => u.slice(0, -1));
    setChat((c) => [...c, { role: "ai", text: "Reverted the last change." }]);
  }

  const cfg = built?.config;
  const st = STYLES[styleId];
  const factById = useMemo(() => new Map((built?.facts ?? []).map((f) => [f.id, f.text])), [built]);
  const visibleSeries = built ? built.series.filter((s) => !built.config.series.find((d) => d.id === s.id)?.hidden && s.points.length) : [];

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[340px_minmax(0,1fr)]">
      {/* Left rail */}
      <aside className="space-y-4">
        <div className={`${card} p-4`}>
          <div className={label}>Research idea</div>
          <textarea value={idea} onChange={(e) => setIdea(e.target.value)} rows={4}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) generate(); }}
            placeholder="e.g. Compare the S&P 500 with European equities over 10 years in USD"
            className="mt-2 w-full resize-none rounded-lg border border-[#e5e7eb] px-3 py-2 text-[13.5px] leading-relaxed outline-none focus:border-[#2f6fde] focus:ring-2 focus:ring-[#2f6fde]/15" />
          <button onClick={() => generate()} disabled={!idea.trim() || stage === "planning"} className={`${btnPrimary} mt-2 w-full h-9`}>
            {stage === "planning" ? "Designing charts…" : "Propose charts  ⌘↵"}
          </button>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {EXAMPLES.map((ex) => (
              <button key={ex} onClick={() => generate(ex)} className="rounded-full border border-[#e5e7eb] bg-[#fafbfc] px-2.5 py-1 text-left text-[11.5px] text-[#4b5563] hover:border-[#2f6fde] hover:text-[#0c1b38]">{ex}</button>
            ))}
          </div>
        </div>

        <div className={`${card} p-4 space-y-3`}>
          <div className={label}>House style</div>
          <div className="grid grid-cols-2 gap-1.5">
            {(Object.keys(STYLES) as HouseStyle[]).map((k) => (
              <button key={k} onClick={() => setStyleId(k)}
                className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-[12px] ${styleId === k ? "border-[#2f6fde] bg-[#eef3fc]" : "border-[#e5e7eb] hover:bg-[#f9fafb]"}`}>
                <span className="flex">{STYLES[k].palette.slice(0, 3).map((c) => <span key={c} className="h-3 w-1.5" style={{ background: c }} />)}</span>
                <span className="truncate text-[#0c1b38]">{STYLES[k].name.replace(" style", "")}</span>
              </button>
            ))}
          </div>
          <div className="text-[11px] text-[#9ca3af]">Labels as “{st.label} N:”, palette and rules modelled on the house’s published research.</div>
        </div>

        <div className={`${card} p-4 space-y-2`}>
          <div className={label}>Your data</div>
          <CsvUpload datasets={custom} onChange={setCustom} />
          {custom.length > 0 && <Toggle on={customOnly} onChange={setCustomOnly}>Use only my uploads</Toggle>}
          <div className="text-[11px] text-[#9ca3af]">Live sources: FRED, Yahoo Finance (indices, ETFs, stocks, FX, futures), NBER. Each series comes from exactly one source.</div>
        </div>
      </aside>

      {/* Main */}
      <section className="min-w-0 space-y-4">
        {err && <ErrorBox msg={err} onClose={() => setErr("")} />}

        {stage === "idle" && (
          <div className={`${card} flex min-h-[420px] flex-col items-center justify-center p-10 text-center`}>
            <div className="text-[22px] font-semibold tracking-tight text-[#0c1b38]">Describe the argument. Get the exhibit.</div>
            <p className="mt-2 max-w-lg text-[14px] leading-relaxed text-[#6b7280]">
              The planner picks verified series, checks every proposal against live data, and the analyst writes a headline and takeaways that cite the computed numbers — nothing invented.
            </p>
            <div className="mt-6 grid max-w-2xl grid-cols-3 gap-3 text-left">
              {[["1", "Propose", "3–4 distinct angles, each pre-checked against live data"], ["2", "Build", "Common start date, common currency, recession shading"], ["3", "Refine & export", "Edit in plain English; export PNG, Excel with a native chart, Python"]].map(([n, h, d]) => (
                <div key={n} className="rounded-lg bg-[#f6f8fb] p-3">
                  <div className="text-[11px] font-semibold text-[#2f6fde]">STEP {n}</div>
                  <div className="mt-0.5 text-[13px] font-semibold text-[#0c1b38]">{h}</div>
                  <div className="mt-1 text-[12px] leading-snug text-[#6b7280]">{d}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {stage === "planning" && <div className={`${card} p-6`}><Spinner text="Choosing series and checking each proposal against live data…" /></div>}

        {(stage === "proposals" || stage === "building") && (
          <div className="space-y-3">
            {thesis && <div className="text-[13px] text-[#4b5563]"><span className="font-semibold text-[#0c1b38]">Thesis: </span>{thesis}</div>}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {proposals.map((p) => (
                <button key={p.id} onClick={() => choose(p)} disabled={stage === "building"}
                  className={`${card} group p-4 text-left transition-all hover:border-[#2f6fde] hover:shadow-md disabled:opacity-60`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="text-[14px] font-semibold leading-snug text-[#0c1b38]">{p.config.title}</div>
                    {p.analysis ? <span className="shrink-0 rounded-full bg-[#eef3fc] px-2 py-0.5 text-[10.5px] font-semibold text-[#173a7a]">⚙ Computed · Python</span> : (
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${p.verified ? "bg-[#ecfdf3] text-[#147a4f]" : "bg-[#fff7e6] text-[#a16207]"}`}>
                      {p.verified ? "✓ Data verified" : "Partial data"}
                    </span>)}
                  </div>
                  <div className="mt-1 text-[12.5px] leading-snug text-[#6b7280]">{p.angle}</div>
                  {p.analysis ? (
                    <div className="mt-3 rounded-lg bg-[#fafbfc] px-3 py-2 font-mono text-[10.5px] leading-snug text-[#4b5563]">{p.analysis.refs.join(" · ")}{p.analysis.start ? ` · since ${p.analysis.start.slice(0, 4)}` : ""}<br />daily data → Python sandbox → exact numbers, n and CIs</div>
                  ) : <div className="mt-3 rounded-lg bg-[#fafbfc] px-2 py-1"><Sparkline series={p.preview} colors={st.palette} /></div>}
                  <div className="mt-2 flex flex-wrap gap-1">
                    {p.config.series.filter((s) => !s.hidden).map((s) => (
                      <span key={s.id} className="rounded bg-[#f3f4f6] px-1.5 py-0.5 text-[10.5px] text-[#4b5563]">{s.label} · {s.source}</span>
                    ))}
                    {p.config.derived.map((d) => <span key={d.id} className="rounded bg-[#eef3fc] px-1.5 py-0.5 text-[10.5px] text-[#173a7a]">{d.label}</span>)}
                    <span className="rounded bg-[#f3f4f6] px-1.5 py-0.5 text-[10.5px] text-[#4b5563]">{p.config.start ? `Since ${p.config.start.slice(0, 4)}` : p.config.range} · {TRANSFORMS.find((t) => t.id === p.config.transform)?.label}{p.config.currency === "USD" ? " · USD" : ""}</span>
                  </div>
                  {p.warnings.length > 0 && <div className="mt-2 text-[11px] text-[#a16207]">{p.warnings[0]}</div>}
                </button>
              ))}
            </div>
            {stage === "building" && <div className={`${card} p-4`}><Spinner text={buildingAnalysis ? "Fetching daily history and running the analysis in Python (usually 30–90 seconds)…" : "Fetching full history, computing statistics, writing commentary…"} /></div>}
          </div>
        )}

        {stage === "chart" && built && cfg && (
          <>
            {/* Toolbar */}
            <div className={`${card} flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3`}>
              <button onClick={() => setStage("proposals")} className="text-[12.5px] text-[#2f6fde] hover:underline">← Proposals</button>
              {built.analysis && <span className="rounded-md bg-[#eef3fc] px-2 py-1 text-[11.5px] font-medium text-[#173a7a]">⚙ Computed in Python on daily data — ask the copilot to change buckets, windows, CIs or series</span>}
              {!built.analysis && <>
              <Seg size="xs" value={cfg.start ? ("" as Range) : cfg.range} options={RANGES.map((r) => ({ id: r, label: r }))} onChange={(range) => rebuild({ range, start: undefined })} />
              {cfg.start && <span className="rounded-md bg-[#eef3fc] px-2 py-1 text-[11.5px] font-medium text-[#173a7a]">Since {cfg.start.slice(0, 7)}</span>}
              <select value={cfg.transform} onChange={(e) => rebuild({ transform: e.target.value as Transform })}
                className="h-7 rounded-md border border-[#e5e7eb] bg-white px-2 text-[12.5px]">
                {TRANSFORMS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
              <select value={cfg.chartType} onChange={(e) => rebuild({ chartType: e.target.value as ChartType })}
                className="h-7 rounded-md border border-[#e5e7eb] bg-white px-2 text-[12.5px]">
                {CHART_TYPES.filter((t) => t.id !== "analog" || cfg.events?.length).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
              {cfg.chartType === "snapshot" && (
                <select value={cfg.snapshotMetric ?? "total_return"} onChange={(e) => rebuild({ snapshotMetric: e.target.value as ChartConfig["snapshotMetric"] })}
                  className="h-7 rounded-md border border-[#e5e7eb] bg-white px-2 text-[12.5px]">
                  <option value="total_return">Total return</option><option value="cagr">CAGR</option><option value="volatility">Volatility</option>
                  <option value="max_drawdown">Max drawdown</option><option value="latest">Latest value</option>
                </select>
              )}
              <Seg size="xs" value={cfg.currency} options={[{ id: "native", label: "Local ccy" }, { id: "USD", label: "USD" }]} onChange={(currency) => rebuild({ currency })} />
              </>}
              <div className="flex flex-wrap items-center gap-3">
                {!built.analysis && <>
                <Toggle on={cfg.options.recessions} onChange={(v) => rebuild({ options: { ...cfg.options, recessions: v } })}>Recessions</Toggle>
                <Toggle on={cfg.options.endLabels} onChange={(v) => setBuilt({ ...built, config: { ...cfg, options: { ...cfg.options, endLabels: v } } })}>End labels</Toggle>
                {cfg.options.endLabels && <Seg size="xs" value={endLabelMode} options={[{ id: "value", label: "Value" }, { id: "name", label: "Name, value" }]} onChange={setEndLabelMode} />}
                <Toggle on={cfg.options.logScale} onChange={(v) => setBuilt({ ...built, config: { ...cfg, options: { ...cfg.options, logScale: v } } })}>Log</Toggle>
                {(cfg.chartType === "line" || cfg.chartType === "area") && <Toggle on={!!cfg.options.bands} onChange={(v) => rebuild({ options: { ...cfg.options, bands: v } })}>±σ bands</Toggle>}
                </>}
                {cfg.chartType !== "scatter" && (
                  <AxisLimits label={cfg.chartType === "snapshot" ? "Bar axis" : "Y axis"} min={cfg.options.axisMin} max={cfg.options.axisMax}
                    onChange={(axisMin, axisMax) => { setUndoStack((u) => [...u.slice(-19), { built, commentary, headline }]); setBuilt({ ...built, config: { ...cfg, options: { ...cfg.options, axisMin, axisMax } } }); }} />
                )}
                {cfg.chartType !== "snapshot" && cfg.chartType !== "scatter" && built.series.some((x) => x.axis === "right" && x.points.length) && built.series.some((x) => x.axis === "left" && x.points.length) && (
                  <AxisLimits label="RHS" min={cfg.options.axisMinR} max={cfg.options.axisMaxR}
                    onChange={(axisMinR, axisMaxR) => { setUndoStack((u) => [...u.slice(-19), { built, commentary, headline }]); setBuilt({ ...built, config: { ...cfg, options: { ...cfg.options, axisMinR, axisMaxR } } }); }} />
                )}
                {undoStack.length > 0 && <button onClick={undo} disabled={!!busy} className="text-[12px] text-[#2f6fde] hover:underline disabled:opacity-40">↶ Undo</button>}
              </div>
              {busy && <Spinner text={busy} />}
            </div>

            <div className="grid grid-cols-1 gap-4 2xl:grid-cols-[minmax(0,1fr)_320px]">
              <div className="min-w-0 space-y-4">
                <div className={`${card} overflow-hidden`}>
                  <InstitutionalChart ref={exhibitRef} built={built} headline={headline} styleId={styleId} exhibitNo={showNo ? exhibitNo : 0} branding={branding}
                    takeaways={withTakeaways ? commentary?.bullets.map((b) => b.text) : undefined} takeawaysSide={takeawaysSide}
                    endLabelMode={endLabelMode} elements={elements}
                    onMoveNote={(id, x, y) => setElements((els) => els.map((e) => (e.id === id && e.kind === "note" ? { ...e, x, y } : e)))} />
                </div>

                <AddToChart built={built} custom={custom} elements={elements} setElements={setElements} busy={!!busy}
                  onAddSeries={(h, axis) => {
                    if (cfg.series.some((s) => s.source === h.source && s.code === h.code)) return;
                    const n = cfg.series.length + cfg.derived.length + 1;
                    rebuild({ series: [...cfg.series, { id: `s${n}${Date.now().toString(36).slice(-3)}`, source: h.source, code: h.code, label: h.label.replace(/\s*\(.*?\)\s*$/, "").slice(0, 40), axis }] });
                  }}
                  onAddDerived={(op, a, b) => {
                    const la = built.series.find((s) => s.id === a)?.label ?? a, lb = built.series.find((s) => s.id === b)?.label ?? b;
                    rebuild({ derived: [...cfg.derived, { id: `d${Date.now().toString(36)}`, label: op === "ratio" ? `${la} / ${lb}` : `${la} − ${lb}`, op, a, b, axis: "right" }] });
                  }}
                  onAddCallout={(date, text) => {
                    const ts = built.rows.map((r) => r.t as number); const t = Date.parse(`${date}T00:00:00Z`);
                    const near = ts.reduce((best, x) => (Math.abs(x - t) < Math.abs(best - t) ? x : best), ts[0]);
                    setUndoStack((u) => [...u.slice(-19), { built, commentary, headline }]);
                    setBuilt({ ...built, config: { ...cfg, annotations: [...cfg.annotations, { date: new Date(near).toISOString().slice(0, 10), label: text.slice(0, 32) }] } });
                  }} />

                {/* Title + exhibit number controls */}
                <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                  {editingTitle ? (
                    <input autoFocus value={headline} onChange={(e) => setHeadline(e.target.value)} onBlur={() => setEditingTitle(false)}
                      onKeyDown={(e) => e.key === "Enter" && setEditingTitle(false)} className="h-8 flex-1 rounded-lg border border-[#2f6fde] px-2 text-[13px] outline-none" />
                  ) : <button onClick={() => setEditingTitle(true)} className={btnGhost}>✎ Edit headline</button>}
                  <Toggle on={showNo} onChange={setShowNo}>{st.label} number</Toggle>
                  {showNo && <input type="number" min={1} value={exhibitNo} onChange={(e) => setExhibitNo(Math.max(1, +e.target.value || 1))} className="h-8 w-14 rounded-lg border border-[#e5e7eb] px-2" />}
                  <Toggle on={withTakeaways} onChange={setWithTakeaways}>Takeaways in exhibit</Toggle>
                  {withTakeaways && <Seg size="xs" value={takeawaysSide ? "side" : "below"} options={[{ id: "below", label: "Below" }, { id: "side", label: "Side panel" }]} onChange={(v) => setTakeawaysSide(v === "side")} />}
                </div>

                {/* Exports */}
                <div className={`${card} flex flex-wrap items-center gap-2 px-4 py-3`}>
                  <span className={`${label} mr-1`}>Export</span>
                  <button className={btnGhost} onClick={() => exhibitRef.current && exportPNG(exhibitRef.current, headline)}>PNG (3×)</button>
                  <button className={btnGhost} onClick={async () => { if (exhibitRef.current) { await copyPNG(exhibitRef.current); setBusy("Copied to clipboard"); setTimeout(() => setBusy(""), 1500); } }}>Copy image</button>
                  <button className={btnGhost} onClick={() => exhibitRef.current && exportSVG(exhibitRef.current, headline)}>SVG</button>
                  {built.analysis ? (<>
                    <button className={btnGhost} onClick={() => exportAnalysisXLSX(built, headline)}>Excel (results)</button>
                    <button className={btnGhost} onClick={() => exportAnalysisCSV(built, headline)}>CSV</button>
                    <button className={btnGhost} onClick={() => exportAnalysisCode(built, headline)}>Python code</button>
                  </>) : (<>
                  <button className={btnGhost} onClick={() => exportXLSX(built, { title: headline, type: cfg.chartType === "bar" ? "column" : cfg.chartType === "area" ? "area" : cfg.chartType === "scatter" ? "scatter" : cfg.chartType === "combo" ? "combo" : "line", commentary, nativeChart: cfg.chartType !== "snapshot", colors: st.palette })}>Excel + native chart</button>
                  <button className={btnGhost} onClick={() => exportCSV(built, headline)}>CSV</button>
                  <button className={btnGhost} onClick={() => exportPython(built, headline, styleId)}>Python</button>
                  </>)}
                  <span className="ml-auto text-[11px] text-[#9ca3af]">Exports run in your browser — no AI cost</span>
                </div>

                {built.warnings.length > 0 && (
                  <div className="rounded-lg border border-[#fde68a] bg-[#fffbeb] px-3 py-2 text-[12px] text-[#92400e]">{built.warnings.join(" ")}</div>
                )}
                {built.analysis && (
                  <details className={`${card} px-4 py-3`}>
                    <summary className="cursor-pointer text-[12.5px] font-medium text-[#0c1b38]">Method, results table &amp; code</summary>
                    <div className="mt-2 space-y-3 text-[12px] text-[#374151]">
                      <div><span className="font-semibold">Task: </span>{built.analysis.task}</div>
                      {built.analysis.method && <div><span className="font-semibold">Method: </span>{built.analysis.method}</div>}
                      {built.analysis.table && (
                        <div className="max-h-72 overflow-auto rounded border border-[#e5e7eb]">
                          <table className="w-full text-[11.5px] tabular-nums">
                            <thead className="sticky top-0 bg-[#f6f8fb]"><tr>{built.analysis.table.columns.map((c, i) => <th key={i} className={`px-2 py-1 font-semibold ${i ? "text-right" : "text-left"}`}>{c}</th>)}</tr></thead>
                            <tbody>{built.analysis.table.rows.map((r, i) => <tr key={i} className="border-t border-[#f3f4f6]">{r.map((v, j) => <td key={j} className={`px-2 py-0.5 ${j ? "text-right" : ""}`}>{typeof v === "number" ? +v.toFixed(4) : v ?? "–"}</td>)}</tr>)}</tbody>
                          </table>
                        </div>
                      )}
                      {!!built.code?.length && <pre className="max-h-80 overflow-auto rounded bg-[#0c1b38] p-3 text-[11px] leading-relaxed text-[#e5e7eb]">{built.code.join("\n\n# ───\n\n")}</pre>}
                    </div>
                  </details>
                )}
              </div>

              {/* Analyst panel */}
              <div className="space-y-4">
                <div className={`${card} p-4`}>
                  <div className="flex items-center justify-between">
                    <div className={label}>Key takeaways</div>
                    <button onClick={rewrite} disabled={!!busy} className="text-[11.5px] text-[#2f6fde] hover:underline disabled:opacity-40">Rewrite</button>
                  </div>
                  <ul className="mt-2 space-y-2.5">
                    {commentary?.bullets.map((b, i) => (
                      <li key={i} className="border-l-2 pl-3 text-[13px] leading-relaxed text-[#0c1b38]" style={{ borderColor: st.accent }}>
                        {b.text}
                        <span className="ml-1 inline-flex gap-1 align-middle">
                          {b.facts.map((f) => (
                            <span key={f} title={factById.get(f)} className="cursor-help rounded bg-[#f3f4f6] px-1 font-mono text-[9.5px] text-[#6b7280]">{f}</span>
                          ))}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <details className="mt-3">
                    <summary className="cursor-pointer text-[11.5px] text-[#6b7280]">Computed facts ({built.facts.length})</summary>
                    <ul className="mt-2 space-y-1">
                      {built.facts.map((f) => <li key={f.id} className="text-[11.5px] leading-snug text-[#4b5563]"><span className="font-mono text-[#9ca3af]">{f.id}</span> {f.text}</li>)}
                    </ul>
                  </details>
                </div>

                {built.stats.length > 0 && <div className={`${card} p-4`}>
                  <div className={label}>Statistics</div>
                  <table className="mt-2 w-full table-fixed text-[11.5px] [&_td]:px-1 [&_th]:px-1">
                    <colgroup><col className="w-[38%]" /><col /><col /><col /><col /></colgroup>
                    <thead><tr className="text-[#9ca3af]"><th className="text-left font-medium">Series</th><th className="text-right font-medium">Chg</th><th className="text-right font-medium">CAGR</th><th className="text-right font-medium">Vol</th><th className="text-right font-medium">MDD</th></tr></thead>
                    <tbody>
                      {built.stats.map((s, i) => {
                        const rate = ["%", "pp", "bp"].includes(visibleSeries.find((v) => v.id === s.id)?.unit ?? "") && !["rebase100", "pct_from_start"].includes(cfg.transform);
                        return (
                          <tr key={s.id} className="border-t border-[#f3f4f6]">
                            <td className="truncate py-1" title={s.label}><span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: st.palette[i % st.palette.length] }} />{s.label}</td>
                            <td className="text-right tabular-nums">{rate ? `${s.change >= 0 ? "+" : ""}${(s.change * 100).toFixed(0)}bp` : `${s.change >= 0 ? "+" : ""}${s.change.toFixed(1)}%`}</td>
                            <td className="text-right tabular-nums">{s.cagr != null ? `${s.cagr.toFixed(1)}%` : "–"}</td>
                            <td className="text-right tabular-nums">{s.vol != null ? `${s.vol.toFixed(1)}%` : "–"}</td>
                            <td className="text-right tabular-nums">{s.maxDrawdown != null ? `${s.maxDrawdown.toFixed(0)}%` : "–"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>}

                <div className={`${card} flex flex-col p-4`}>
                  <div className="flex items-center justify-between">
                    <div className={label}>Chart copilot</div>
                    <span className="text-[10.5px] text-[#9ca3af]">Sees the data, facts &amp; your conversation</span>
                  </div>
                  {chat.length === 0 && (
                    <p className="mt-1 text-[12px] leading-snug text-[#6b7280]">Ask about the chart (&ldquo;why did Europe lag in 2022?&rdquo;, &ldquo;how stretched is this vs history?&rdquo;) or tell it what to change (&ldquo;add the Nikkei&rdquo;, &ldquo;mark the SVB collapse&rdquo;, &ldquo;advance the curve 12 months&rdquo;).</p>
                  )}
                  <div ref={chatEnd} className="mt-2 max-h-80 space-y-2 overflow-auto">
                    {chat.map((m, i) => m.role === "user" ? (
                      <div key={i} className="ml-6 rounded-lg bg-[#0c1b38] px-3 py-2 text-[12.5px] leading-snug text-white">{m.text}</div>
                    ) : (
                      <div key={i} className="mr-4 rounded-lg bg-[#f3f4f6] px-3 py-2 text-[12.5px] leading-snug text-[#0c1b38]">
                        <div>{m.text}</div>
                        {m.answer && (
                          <div className="mt-1.5 border-l-2 border-[#2f6fde] pl-2 text-[12.5px] leading-relaxed text-[#1f2937]">
                            {m.answer.split(/(\[F\d+(?:\s*,\s*F\d+)*\])/g).map((part, j) => /^\[F\d+/.test(part)
                              ? <span key={j} title={part.slice(1, -1).split(/\s*,\s*/).map((id) => `${id}: ${factById.get(id) ?? ""}`).join("\n")}
                                  className="mx-0.5 cursor-help rounded bg-white px-1 text-[10px] font-semibold text-[#2f6fde]">{part.slice(1, -1)}</span>
                              : <span key={j}>{part}</span>)}
                          </div>
                        )}
                        {!!m.changes?.length && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {m.changes.map((c) => <span key={c} className="rounded bg-white px-1.5 py-0.5 text-[10.5px] font-medium text-[#173a7a]">{c}</span>)}
                          </div>
                        )}
                        {!!m.warnings?.length && <div className="mt-1 text-[11px] text-[#92400e]">{m.warnings.join(" ")}</div>}
                      </div>
                    ))}
                    {busy.startsWith("Thinking…") && <div className="mr-4 rounded-lg bg-[#f3f4f6] px-3 py-2"><Spinner text={busy.length > 10 ? "Running the computation in Python on the full daily history…" : "Reading the chart…"} /></div>}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(suggest.length ? suggest : commentary?.followUps ?? []).concat(["Mark the key turning points", "How stretched is this vs history?", "Show relative performance as a ratio"]).filter((x, i, arr) => arr.indexOf(x) === i).slice(0, 5).map((f) => (
                      <button key={f} onClick={() => send(f)} disabled={!!busy} className="rounded-full border border-[#e5e7eb] px-2.5 py-1 text-left text-[11.5px] text-[#4b5563] hover:border-[#2f6fde] disabled:opacity-40">{f}</button>
                    ))}
                  </div>
                  <div className="mt-2 flex gap-2">
                    <input value={msg} onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} disabled={!!busy}
                      placeholder="Ask or instruct — e.g. why the gap since 2022? / add Nikkei"
                      className="h-9 flex-1 rounded-lg border border-[#e5e7eb] px-3 text-[13px] outline-none focus:border-[#2f6fde]" />
                    <button onClick={() => send()} disabled={!msg.trim() || !!busy} className={`${btnPrimary} h-9`}>Send</button>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

// ── TAB 2: Excel-style charts (manual, zero AI) ──────────────────────────────

function ExcelTab({ custom, setCustom }: { custom: CustomDataset[]; setCustom: (d: CustomDataset[]) => void }) {
  const [series, setSeries] = useState<SeriesDef[]>([]);
  const [range, setRange] = useState<Range>("5Y");
  const [transform, setTransform] = useState<Transform>("level");
  const [currency, setCurrency] = useState<"native" | "USD">("native");
  const [type, setType] = useState<ExcelType>("line");
  const [title, setTitle] = useState("Chart Title");
  const [legend, setLegend] = useState<"bottom" | "right" | "top" | "none">("bottom");
  const [dataLabels, setDataLabels] = useState(false);
  const [axisX, setAxisX] = useState(""); const [axisY, setAxisY] = useState("");
  const [built, setBuilt] = useState<BuiltChart | null>(null);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const [themeId, setThemeId] = useLocal("gb.xl.theme", "office");
  const [colorMode, setColorMode] = useLocal<ExcelColorMode>("gb.xl.colors", "colorful1");
  const [lookId, setLookId] = useLocal("gb.xl.look", 1);
  const [fontOverride, setFontOverride] = useLocal("gb.xl.font", "");
  const ref = useRef<HTMLDivElement>(null);
  const theme = EXCEL_THEMES.find((t) => t.id === themeId) ?? EXCEL_THEMES[0];
  const look = EXCEL_LOOKS.find((l) => l.id === lookId) ?? EXCEL_LOOKS[0];
  const design: ExcelDesign = { palette: excelPalette(theme, colorMode), font: fontOverride || theme.font, look };
  const xlLook = { bg: look.bg, text: look.text, gridColor: look.gridColor, grid: look.grid, lineW: look.lineW, markers: look.markers,
    labels: (dataLabels && look.labels === "none" ? "last" : look.labels) === "all" && (built?.rows.length ?? 0) <= 40 ? "all" as const : "none" as const };

  useEffect(() => {
    if (!series.length) return;
    const chartType: ChartType = type === "scatter" ? "scatter" : ["column", "bar", "stacked", "stacked100"].includes(type) ? "bar" : type === "area" || type === "stacked_area" ? "area" : type === "combo" ? "combo" : "line";
    const config: ChartConfig = { title, chartType, series, derived: [], range, transform, currency,
      options: { recessions: false, endLabels: false, logScale: false, legend: "bottom", gridlines: true }, annotations: [] };
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBusy(true); setErr("");
    post<{ built: BuiltChart }>("/api/graphs/build", { config, custom })
      .then((r) => { if (!cancelled) setBuilt(r.built); })
      .catch((e) => { if (!cancelled) setErr(e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; };
    // title is display-only; exclude so typing doesn't refetch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, range, transform, currency, type, custom]);

  const add = (h: Hit) => {
    if (series.length >= 8 || series.some((s) => s.source === h.source && s.code === h.code)) return;
    setSeries([...series, { id: `s${Date.now().toString(36)}`, source: h.source, code: h.code, label: h.label.replace(/\s*\(.*?\)\s*$/, "").slice(0, 40), axis: "left" }]);
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[340px_minmax(0,1fr)]">
      <aside className="space-y-4">
        <div className={`${card} p-4 space-y-3`}>
          <div className={label}>Series ({series.length}/8)</div>
          <SeriesSearch onPick={add} custom={custom} />
          {series.map((s, i) => (
            <div key={s.id} className="rounded-lg border border-[#e5e7eb] p-2">
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: design.palette[i % design.palette.length] }} />
                <input value={s.label} onChange={(e) => setSeries(series.map((x) => x.id === s.id ? { ...x, label: e.target.value } : x))}
                  className="min-w-0 flex-1 rounded border border-transparent px-1 text-[12.5px] font-medium hover:border-[#e5e7eb] focus:border-[#2f6fde] outline-none" />
                <button onClick={() => setSeries(series.filter((x) => x.id !== s.id))} className="text-[#9ca3af] hover:text-[#b91c1c]">✕</button>
              </div>
              <div className="mt-1.5 flex items-center justify-between">
                <span className="font-mono text-[10.5px] text-[#9ca3af]">{s.source} · {s.code}</span>
                <Seg size="xs" value={s.axis} options={[{ id: "left", label: "Left" }, { id: "right", label: "Right" }]}
                  onChange={(axis) => setSeries(series.map((x) => x.id === s.id ? { ...x, axis } : x))} />
              </div>
            </div>
          ))}
          <CsvUpload datasets={custom} onChange={setCustom} />
        </div>
        <div className={`${card} p-4 space-y-3`}>
          <div className={label}>Data</div>
          <Seg size="xs" value={range} options={RANGES.map((r) => ({ id: r, label: r }))} onChange={setRange} />
          <div className="flex gap-2">
            <select value={transform} onChange={(e) => setTransform(e.target.value as Transform)} className="h-8 flex-1 rounded-lg border border-[#e5e7eb] px-2 text-[12.5px]">
              {TRANSFORMS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
            <Seg size="xs" value={currency} options={[{ id: "native", label: "Local" }, { id: "USD", label: "USD" }]} onChange={setCurrency} />
          </div>
        </div>
        <div className={`${card} p-4 space-y-3`}>
          <div className={label}>Format</div>
          <div className="grid grid-cols-3 gap-1.5">
            {([["line", "Line"], ["line_markers", "Line + markers"], ["column", "Column"], ["bar", "Bar"], ["stacked", "Stacked"], ["stacked100", "100% stacked"], ["area", "Area"], ["stacked_area", "Stacked area"], ["combo", "Combo"], ["scatter", "Scatter"], ["heatmap", "Returns heatmap"]] as [ExcelType, string][]).map(([id, l]) => (
              <button key={id} onClick={() => setType(id)} className={`h-8 rounded-lg border text-[11.5px] ${type === id ? "border-[#4472C4] bg-[#eef3fc] text-[#173a7a]" : "border-[#e5e7eb] hover:bg-[#f9fafb]"}`}>{l}</button>
            ))}
          </div>
          {type === "combo" && <div className="text-[11px] text-[#9ca3af]">Left-axis series → columns, right-axis series → lines (the GS bars-LHS / line-RHS layout).</div>}
          {type === "heatmap" && <div className="text-[11px] text-[#9ca3af]">Quarterly (≤5Y) or calendar-year % change per series, red→green — the table format desks use for FX and index returns. Use Level transform.</div>}
          {type === "scatter" && <div className="text-[11px] text-[#9ca3af]">First series = X, second = Y.</div>}
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Chart title" className="h-8 w-full rounded-lg border border-[#e5e7eb] px-2 text-[12.5px]" />
          <div className="flex gap-2">
            <input value={axisX} onChange={(e) => setAxisX(e.target.value)} placeholder="X axis title" className="h-8 min-w-0 flex-1 rounded-lg border border-[#e5e7eb] px-2 text-[12.5px]" />
            <input value={axisY} onChange={(e) => setAxisY(e.target.value)} placeholder="Y axis title" className="h-8 min-w-0 flex-1 rounded-lg border border-[#e5e7eb] px-2 text-[12.5px]" />
          </div>
          <div className="flex items-center justify-between">
            <Seg size="xs" value={legend} options={[{ id: "top", label: "↑" }, { id: "bottom", label: "Legend ↓" }, { id: "right", label: "→" }, { id: "none", label: "None" }]} onChange={setLegend} />
            <Toggle on={dataLabels} onChange={setDataLabels}>Labels</Toggle>
          </div>
        </div>
        <div className={`${card} p-4 space-y-3`}>
          <div className={label}>Design</div>
          <div>
            <div className="mb-1 text-[11px] font-medium text-[#6b7280]">Theme colours (Page Layout → Colors)</div>
            <select value={theme.id} onChange={(e) => setThemeId(e.target.value)} className="h-8 w-full rounded-lg border border-[#e5e7eb] px-2 text-[12.5px]">
              {(["Office", "Bank house"] as const).map((g) => (
                <optgroup key={g} label={g === "Office" ? "Office themes" : "Bank house palettes"}>
                  {EXCEL_THEMES.filter((t) => t.group === g).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </optgroup>
              ))}
            </select>
            <div className="mt-1.5 flex h-3 overflow-hidden rounded">{design.palette.slice(0, 6).map((c, i) => <span key={i} className="flex-1" style={{ background: c }} />)}</div>
          </div>
          <div>
            <div className="mb-1 text-[11px] font-medium text-[#6b7280]">Change colours</div>
            <select value={colorMode} onChange={(e) => setColorMode(e.target.value as ExcelColorMode)} className="h-8 w-full rounded-lg border border-[#e5e7eb] px-2 text-[12.5px]">
              {EXCEL_COLOR_MODES.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div>
            <div className="mb-1 text-[11px] font-medium text-[#6b7280]">Chart style</div>
            <div className="grid grid-cols-4 gap-1.5">
              {EXCEL_LOOKS.map((l) => (
                <button key={l.id} title={l.name} onClick={() => setLookId(l.id)}
                  className={`relative h-12 overflow-hidden rounded-md border ${lookId === l.id ? "border-[#4472C4] ring-2 ring-[#4472C4]/25" : "border-[#e5e7eb] hover:border-[#9ca3af]"}`}
                  style={{ background: l.bg, borderRadius: Math.min(l.radius, 6) }}>
                  <svg viewBox="0 0 60 40" className="absolute inset-0 h-full w-full">
                    {l.plotBg !== "transparent" && <rect x="4" y="6" width="52" height="28" fill={l.plotBg} />}
                    {l.grid !== "none" && [12, 20, 28].map((y) => <line key={y} x1="4" x2="56" y1={y} y2={y} stroke={l.gridColor} strokeWidth="0.8" strokeDasharray={l.grid === "dashed" ? "2 1.5" : undefined} />)}
                    {l.grid === "majorMinor" && [17, 30, 43].map((x) => <line key={x} y1="6" y2="34" x1={x} x2={x} stroke={l.gridColor} strokeWidth="0.6" />)}
                    {[[design.palette[0], "6,28 18,20 30,24 42,12 54,15"], [design.palette[1], "6,32 18,27 30,29 42,22 54,24"]].map(([c, pts]) => (
                      <polyline key={c} points={pts} fill="none" stroke={c} strokeWidth={l.lineW * 0.55} strokeLinejoin="round" />
                    ))}
                    {l.markers !== "none" && "6,28 18,20 30,24 42,12 54,15".split(" ").map((pt) => { const [x, y] = pt.split(",").map(Number); return <circle key={pt} cx={x} cy={y} r="1.8" fill={l.markers === "hollow" ? l.bg : design.palette[0]} stroke={design.palette[0]} strokeWidth="0.8" />; })}
                    {l.labels !== "none" && <text x="54" y="10" fontSize="5" textAnchor="end" fill={l.text}>12.4</text>}
                  </svg>
                  <span className="absolute bottom-0.5 left-1 text-[8.5px] font-semibold" style={{ color: l.text }}>{l.id}</span>
                </button>
              ))}
            </div>
            <div className="mt-1 text-[11px] text-[#9ca3af]">{look.name}</div>
          </div>
          <div>
            <div className="mb-1 text-[11px] font-medium text-[#6b7280]">Font</div>
            <select value={fontOverride} onChange={(e) => setFontOverride(e.target.value)} className="h-8 w-full rounded-lg border border-[#e5e7eb] px-2 text-[12.5px]">
              <option value="">Theme font</option>
              <option value="Calibri, Carlito, 'Segoe UI', Arial, sans-serif">Calibri</option>
              <option value="Aptos, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif">Aptos</option>
              <option value="Arial, 'Helvetica Neue', sans-serif">Arial</option>
              <option value="'Helvetica Neue', Helvetica, Arial, sans-serif">Helvetica Neue</option>
              <option value="Georgia, 'Times New Roman', serif">Georgia</option>
              <option value="'Times New Roman', Times, serif">Times New Roman</option>
              <option value="Cambria, Georgia, serif">Cambria</option>
              <option value="Verdana, Arial, sans-serif">Verdana</option>
            </select>
          </div>
        </div>
      </aside>

      <section className="min-w-0 space-y-4">
        {err && <ErrorBox msg={err} onClose={() => setErr("")} />}
        {!series.length || !built && !busy && !err ? (
          <div className={`${card} flex min-h-[420px] flex-col items-center justify-center p-10 text-center`}>
            <div className="text-[20px] font-semibold text-[#0c1b38]">Excel-style chart builder</div>
            <p className="mt-2 max-w-md text-[13.5px] text-[#6b7280]">Search any index, ETF, stock, FX pair, future or FRED series, or upload a CSV. Exports a real .xlsx with the data and a native, editable Excel chart. No AI involved.</p>
          </div>
        ) : (
          <>
            <div className="relative">
              {busy && <div className="absolute right-4 top-4 z-10"><Spinner text="Loading" /></div>}
              {built && <ExcelChart ref={ref} built={built} title={title} type={type} legend={legend} dataLabels={dataLabels} axisTitles={{ x: axisX, y: axisY }} design={design} />}
            </div>
            {built && (
              <div className={`${card} flex flex-wrap items-center gap-2 px-4 py-3`}>
                <span className={`${label} mr-1`}>Export</span>
                <button className={btnPrimary} onClick={() => exportXLSX(built, { title, type, nativeChart: type !== "heatmap", colors: design.palette, look: xlLook })}>{type === "heatmap" ? "Excel workbook (data)" : "Excel workbook (native chart)"}</button>
                <button className={btnGhost} onClick={() => ref.current && exportPNG(ref.current, title)}>PNG</button>
                <button className={btnGhost} onClick={() => ref.current && copyPNG(ref.current)}>Copy image</button>
                <button className={btnGhost} onClick={() => exportCSV(built, title)}>CSV</button>
              </div>
            )}
            {built && built.warnings.length > 0 && <div className="rounded-lg border border-[#fde68a] bg-[#fffbeb] px-3 py-2 text-[12px] text-[#92400e]">{built.warnings.join(" ")}</div>}
            {built && (
              <div className={`${card} overflow-auto`}>
                <table className="w-full text-[12px]" style={{ fontFamily: "Calibri, Carlito, 'Segoe UI', sans-serif" }}>
                  <thead className="sticky top-0 bg-[#f2f2f2]"><tr>
                    <th className="border-b border-r border-[#d9d9d9] px-2 py-1 text-left font-semibold">Date</th>
                    {built.series.filter((s) => s.points.length).map((s) => <th key={s.id} className="border-b border-r border-[#d9d9d9] px-2 py-1 text-right font-semibold">{s.label}</th>)}
                  </tr></thead>
                  <tbody>
                    {built.rows.slice(-12).reverse().map((r) => (
                      <tr key={r.t as number}>
                        <td className="border-b border-r border-[#eee] px-2 py-0.5">{new Date(r.t as number).toISOString().slice(0, 10)}</td>
                        {built.series.filter((s) => s.points.length).map((s) => <td key={s.id} className="border-b border-r border-[#eee] px-2 py-0.5 text-right tabular-nums">{r[s.id] != null ? (r[s.id] as number).toLocaleString("en-US", { maximumFractionDigits: 2 }) : ""}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="px-2 py-1 text-[11px] text-[#9ca3af]">Latest 12 of {built.rows.length} rows — full history in the export.</div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

// ── TAB 3: Logic maps & flows ────────────────────────────────────────────────

const FLOW_KINDS: { id: FlowKind; label: string; hint: string; example: string }[] = [
  { id: "business_model", label: "Business model", hint: "How cash and value move between the company, suppliers, financiers and customers", example: "CoreWeave: GPU cloud funded by debt backed by take-or-pay contracts with Microsoft and OpenAI; buys Nvidia GPUs, leases data centres, sells compute by the hour" },
  { id: "value_chain", label: "Value chain", hint: "Inputs → production → distribution → end demand, with chokepoints", example: "AI compute supply chain from ASML lithography to TSMC, HBM memory, Nvidia GPUs, hyperscalers and enterprise AI demand" },
  { id: "decision_tree", label: "Scenario tree", hint: "Questions, branches and outcomes (bull/base/bear)", example: "Fed path in 2027: does inflation fall below 2.5%? Does unemployment rise above 5%? Outcomes for cuts, 10Y yield and S&P 500" },
  { id: "market_map", label: "Market map", hint: "Segments and the players in each", example: "Private credit landscape: direct lenders, BDCs, asset-based finance, insurers, banks partnering with funds" },
  { id: "process", label: "Transmission", hint: "Step-by-step mechanism, e.g. policy → markets", example: "How a stronger dollar transmits to emerging market equities, commodities and US multinational earnings" },
  { id: "bridge", label: "Bridge / waterfall", hint: "Start → signed drivers → end (P&L, valuation, EPS)", example: "S&P 500 EPS bridge 2025 to 2026: revenue growth +$18, margin expansion +$6, buybacks +$3, tax -$2, FX -$1" },
];

type FlowLayoutState = { positions: Positions; laneOff: Positions; labelOff: Record<number, { x: number; y: number }> };
const EMPTY_LAYOUT: FlowLayoutState = { positions: {}, laneOff: {}, labelOff: {} };
const NODE_KINDS: { id: FlowNode["kind"]; label: string }[] = [
  { id: "core", label: "Core (company)" }, { id: "actor", label: "Actor" }, { id: "asset", label: "Asset / product" },
  { id: "metric", label: "Metric" }, { id: "risk", label: "Risk" }, { id: "decision", label: "Decision" },
];
const EDGE_KINDS: { id: FlowEdge["kind"]; label: string }[] = [
  { id: "money", label: "Cash flow" }, { id: "flow", label: "Product / service" }, { id: "risk", label: "Risk" }, { id: "control", label: "Control / ownership" },
];
const inp = "h-8 w-full rounded-lg border border-[#e5e7eb] px-2 text-[12.5px] outline-none focus:border-[#2f6fde]";
const small = "text-[11px] font-medium text-[#6b7280]";

function FlowsTab({ branding, addUsage, active }: { branding: Branding; addUsage: (u: Usage[]) => void; active: boolean }) {
  const [kind, setKind] = useState<FlowKind>("business_model");
  const [desc, setDesc] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [spec, setSpecRaw] = useState<FlowSpec | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const [docInfo, setDocInfo] = useState<{ chars: number; pages: number } | null>(null);
  const [flowStyle, setFlowStyle] = useState<HouseStyle>("crossasset");
  const [labelMode, setLabelMode] = useState<FlowLabelMode>("numbered");
  const [flowNo, setFlowNo] = useState(1);
  const [flowShowNo, setFlowShowNo] = useState(true);
  const [lay, setLay] = useState<FlowLayoutState>(EMPTY_LAYOUT);
  const [sel, setSel] = useState<FlowSel>(null);
  const [showLanes, setShowLanes] = useState(true);
  const [hist, setHist] = useState<{ spec: FlowSpec; lay: FlowLayoutState }[]>([]);
  const [connect, setConnect] = useState<{ to: string; kind: FlowEdge["kind"]; label: string }>({ to: "", kind: "money", label: "" });
  const dragging = useRef(false);
  const ref = useRef<HTMLDivElement>(null);
  const k = FLOW_KINDS.find((x) => x.id === kind)!;

  const snapshot = useCallback(() => { if (spec) setHist((h) => [...h.slice(-29), { spec, lay }]); }, [spec, lay]);
  // Freeze every box where it currently sits so structural edits don't reshuffle a hand-arranged map.
  const frozen = useCallback((): Positions => {
    if (!spec) return {};
    const a = arrange(layoutFlow(spec), lay.positions, lay.laneOff);
    return Object.fromEntries(a.nodes.map((n) => [n.id, { x: n.x - a.shift.x, y: n.y - a.shift.y }]));
  }, [spec, lay]);
  const lastEdit = useRef(0);
  const edit = useCallback((next: FlowSpec, positions?: Positions) => {
    if (Date.now() - lastEdit.current > 800) snapshot(); // typing in a field = one undo step
    lastEdit.current = Date.now();
    setLay((l) => ({ ...l, positions: positions ?? frozen() }));
    setSpecRaw(next);
  }, [snapshot, frozen]);

  async function run() {
    setBusy(true); setErr("");
    try {
      const fd = new FormData();
      fd.set("kind", kind); fd.set("description", desc);
      if (file) fd.set("file", file);
      const r = await fetch("/api/graphs/flow", { method: "POST", body: fd });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      setSpecRaw(j.spec); setLay(EMPTY_LAYOUT); setHist([]); setSel(null); setDocInfo(j.document); addUsage(j.usage);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  const undo = useCallback(() => {
    const last = hist.at(-1); if (!last) return;
    setSpecRaw(last.spec); setLay(last.lay); setHist((h) => h.slice(0, -1)); setSel(null);
  }, [hist]);

  const removeSel = useCallback(() => {
    if (!spec || !sel) return;
    if (sel.type === "node") edit({ ...spec, nodes: spec.nodes.filter((n) => n.id !== sel.id), edges: spec.edges.filter((e) => e.from !== sel.id && e.to !== sel.id) });
    else if (sel.type === "edge") { edit({ ...spec, edges: spec.edges.filter((_, i) => i !== sel.i) }); setLay((l) => ({ ...l, labelOff: {} })); }
    setSel(null);
  }, [spec, sel, edit]);

  // Keyboard: arrows nudge, Delete removes, ⌘Z undoes — only while this tab is open and focus isn't in a field.
  useEffect(() => {
    if (!active || !spec) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); return; }
      if ((e.key === "Delete" || e.key === "Backspace") && sel && sel.type !== "lane") { e.preventDefault(); removeSel(); return; }
      if (sel?.type === "node" && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = e.shiftKey ? 16 : 4;
        const pos = frozen(); const p = pos[sel.id]; if (!p) return;
        const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key] ?? [0, 0];
        snapshot();
        setLay((l) => ({ ...l, positions: { ...pos, [sel.id]: { x: p.x + d[0], y: p.y + d[1] } } }));
      }
      if (e.key === "Escape") setSel(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, spec, sel, undo, removeSel, frozen, snapshot]);

  const editor: FlowEditor = {
    ...lay, selected: sel, onSelect: setSel, showLanes,
    onDrag: (patch, done) => {
      if (!dragging.current) { snapshot(); dragging.current = true; }
      setLay((l) => ({ ...l, ...patch }));
      if (done) dragging.current = false;
    },
  };

  async function clean(fn: () => unknown) {
    setSel(null);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await fn();
  }

  function addNode() {
    if (!spec) return;
    const pos = frozen();
    const id = `n${Date.now().toString(36)}`;
    const vals = Object.values(pos);
    const y = vals.length ? Math.max(...vals.map((p) => p.y)) + 110 : 0;
    const x = vals.length ? Math.min(...vals.map((p) => p.x)) : 0;
    edit({ ...spec, nodes: [...spec.nodes, { id, label: "New box", kind: "actor" }] }, { ...pos, [id]: { x, y } });
    setSel({ type: "node", id });
  }

  const selNode = sel?.type === "node" ? spec?.nodes.find((n) => n.id === sel.id) : undefined;
  const selEdge = sel?.type === "edge" ? spec?.edges[sel.i] : undefined;
  const isGraph = spec && spec.kind !== "market_map" && spec.kind !== "bridge";
  const setNode = (patch: Partial<FlowNode>) => spec && selNode && edit({ ...spec, nodes: spec.nodes.map((n) => (n.id === selNode.id ? { ...n, ...patch } : n)) });
  const setEdge = (patch: Partial<FlowEdge>) => spec && sel?.type === "edge" && edit({ ...spec, edges: spec.edges.map((e, i) => (i === sel.i ? { ...e, ...patch } : e)) });

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[340px_minmax(0,1fr)]">
      <aside className="space-y-4">
        <div className={`${card} p-4 space-y-3`}>
          <div className={label}>Diagram type</div>
          <div className="grid grid-cols-2 gap-1.5">
            {FLOW_KINDS.map((f) => (
              <button key={f.id} onClick={() => setKind(f.id)} className={`h-9 rounded-lg border text-[12.5px] ${kind === f.id ? "border-[#2f6fde] bg-[#eef3fc] text-[#173a7a] font-medium" : "border-[#e5e7eb] hover:bg-[#f9fafb]"}`}>{f.label}</button>
            ))}
          </div>
          <div className="text-[11.5px] text-[#6b7280]">{k.hint}</div>
        </div>
        <div className={`${card} p-4 space-y-3`}>
          <div className={label}>What should it show?</div>
          <textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={5} placeholder={k.example}
            className="w-full resize-none rounded-lg border border-[#e5e7eb] px-3 py-2 text-[13px] leading-relaxed outline-none focus:border-[#2f6fde]" />
          <button onClick={() => setDesc(k.example)} className="text-[11.5px] text-[#2f6fde] hover:underline">Use example</button>
          <label className={`${btnGhost} w-full cursor-pointer`}>
            <input type="file" accept=".pdf,.txt,.md" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            {file ? `📄 ${file.name}` : "Attach primer / 10-K / memo (PDF, TXT)"}
          </label>
          {file && <button onClick={() => setFile(null)} className="text-[11.5px] text-[#9ca3af] hover:text-[#b91c1c]">Remove document</button>}
          <button onClick={run} disabled={busy || (!desc.trim() && !file)} className={`${btnPrimary} h-9 w-full`}>{busy ? "Mapping…" : "Build diagram"}</button>
          <label className={`${btnGhost} w-full cursor-pointer`}>
            <input type="file" accept=".json" className="hidden" onChange={async (e) => {
              const f = e.target.files?.[0]; if (!f) return;
              try {
                const j = JSON.parse(await f.text()) as FlowSpec & { layout?: FlowLayoutState };
                if (!j.kind || !Array.isArray(j.nodes)) throw new Error("Not a CrossAsset logic-map file.");
                const { layout, ...rest } = j;
                setSpecRaw({ ...({ groups: [], bridge: [], edges: [], unit: "", takeaway: "", source: "", subtitle: "", orientation: "LR" } as Partial<FlowSpec>), ...rest } as FlowSpec);
                setLay(layout ?? EMPTY_LAYOUT); setHist([]); setSel(null); setErr("");
              } catch (x) { setErr(x instanceof Error ? x.message : String(x)); }
              e.target.value = "";
            }} />
            Open saved map (.json)
          </label>
          <div className="text-[11px] text-[#9ca3af]">The whole document is read — nothing truncated. Boxes use names and numbers from your text; missing figures are left blank rather than guessed.</div>
        </div>
      </aside>
      <section className="min-w-0 space-y-4">
        {err && <ErrorBox msg={err} onClose={() => setErr("")} />}
        {busy && <div className={`${card} p-6`}><Spinner text={file ? "Reading the document and extracting the structure…" : "Designing the diagram…"} /></div>}
        {!spec && !busy && (
          <div className={`${card} flex min-h-[420px] flex-col items-center justify-center p-10 text-center`}>
            <div className="text-[20px] font-semibold text-[#0c1b38]">Logic maps like a sell-side primer</div>
            <p className="mt-2 max-w-md text-[13.5px] text-[#6b7280]">Business models, supply chains, scenario trees, market maps, transmission mechanisms and bridges. Auto-laid out, then fully editable: drag boxes, lanes and flow numbers, rewrite any text, add or remove boxes and connections.</p>
          </div>
        )}
        {spec && !busy && (
          <>
            <div className={`${card} flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3`}>
              <select value={flowStyle} onChange={(e) => setFlowStyle(e.target.value as HouseStyle)} className="h-7 rounded-md border border-[#e5e7eb] bg-white px-2 text-[12.5px]">
                {(Object.keys(STYLES) as HouseStyle[]).map((id) => <option key={id} value={id}>{STYLES[id].name}</option>)}
              </select>
              {isGraph && <Seg size="xs" value={labelMode} options={[{ id: "numbered", label: "Numbered key" }, { id: "inline", label: "Inline labels" }]} onChange={setLabelMode} />}
              <Toggle on={flowShowNo} onChange={setFlowShowNo}>{STYLES[flowStyle].label} number</Toggle>
              {flowShowNo && <input type="number" min={1} value={flowNo} onChange={(e) => setFlowNo(Math.max(1, +e.target.value || 1))} className="h-7 w-14 rounded-md border border-[#e5e7eb] px-2 text-[12.5px]" />}
              {isGraph && <Toggle on={showLanes} onChange={setShowLanes}>Group outlines</Toggle>}
              <div className="ml-auto flex items-center gap-2">
                {isGraph && <button className={btnGhost} onClick={addNode}>＋ Box</button>}
                {isGraph && <button className={btnGhost} onClick={() => { snapshot(); setLay(EMPTY_LAYOUT); }}>Auto-arrange</button>}
                <button className={btnGhost} onClick={undo} disabled={!hist.length}>↶ Undo</button>
              </div>
            </div>
            {isGraph && <div className="-mt-2 text-[11.5px] text-[#9ca3af]">Drag boxes, group titles and flow numbers · click a box or arrow to edit it · arrows nudge (⇧ = 16px) · Delete removes · ⌘Z undoes. Connectors re-route as you move.</div>}

            <div className="grid grid-cols-1 gap-4 2xl:grid-cols-[minmax(0,1fr)_300px]">
              <div className={`${card} overflow-hidden`}>
                <FlowDiagram ref={ref} spec={spec} branding={branding} styleId={flowStyle} labels={labelMode} exhibitNo={flowShowNo ? flowNo : 0} editor={isGraph ? editor : undefined} />
              </div>

              <div className={`${card} space-y-3 p-4 self-start`}>
                {selNode ? (
                  <>
                    <div className={label}>Box</div>
                    <div><div className={small}>Label</div><input className={inp} value={selNode.label} onChange={(e) => setNode({ label: e.target.value })} /></div>
                    <div><div className={small}>Detail (hard fact)</div><input className={inp} value={selNode.sub ?? ""} onChange={(e) => setNode({ sub: e.target.value || undefined })} placeholder="e.g. 62% of revenue" /></div>
                    <div><div className={small}>Group / lane</div>
                      <input className={inp} list="flow-lanes" value={selNode.lane ?? ""} placeholder="e.g. Customers" onChange={(e) => setNode({ lane: e.target.value || undefined })} />
                      <datalist id="flow-lanes">{[...new Set(spec.nodes.map((n) => n.lane).filter(Boolean))].map((l) => <option key={l} value={l} />)}</datalist></div>
                    <div><div className={small}>Type</div>
                      <select className={inp} value={selNode.kind} onChange={(e) => setNode({ kind: e.target.value as FlowNode["kind"] })}>
                        {NODE_KINDS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                      </select></div>
                    <div className="rounded-lg bg-[#f6f8fb] p-2.5 space-y-2">
                      <div className={small}>Connect to</div>
                      <select className={inp} value={connect.to} onChange={(e) => setConnect({ ...connect, to: e.target.value })}>
                        <option value="">Choose a box…</option>
                        {spec.nodes.filter((n) => n.id !== selNode.id).map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
                      </select>
                      <div className="flex gap-2">
                        <select className={inp} value={connect.kind} onChange={(e) => setConnect({ ...connect, kind: e.target.value as FlowEdge["kind"] })}>
                          {EDGE_KINDS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                        </select>
                      </div>
                      <input className={inp} value={connect.label} onChange={(e) => setConnect({ ...connect, label: e.target.value })} placeholder="Flow label (optional)" />
                      <button className={`${btnPrimary} w-full`} disabled={!connect.to} onClick={() => {
                        edit({ ...spec, edges: [...spec.edges, { from: selNode.id, to: connect.to, kind: connect.kind, label: connect.label || undefined }] });
                        setConnect({ ...connect, to: "", label: "" });
                      }}>Add connection</button>
                    </div>
                    <button className="text-[12px] text-[#b91c1c] hover:underline" onClick={removeSel}>Delete box</button>
                  </>
                ) : selEdge ? (
                  <>
                    <div className={label}>Connection</div>
                    <div><div className={small}>Label</div><input className={inp} value={selEdge.label ?? ""} onChange={(e) => setEdge({ label: e.target.value || undefined })} /></div>
                    <div><div className={small}>Type</div>
                      <select className={inp} value={selEdge.kind} onChange={(e) => setEdge({ kind: e.target.value as FlowEdge["kind"] })}>
                        {EDGE_KINDS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                      </select></div>
                    <div className="grid grid-cols-2 gap-2">
                      <div><div className={small}>From</div><select className={inp} value={selEdge.from} onChange={(e) => setEdge({ from: e.target.value })}>{spec.nodes.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}</select></div>
                      <div><div className={small}>To</div><select className={inp} value={selEdge.to} onChange={(e) => setEdge({ to: e.target.value })}>{spec.nodes.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}</select></div>
                    </div>
                    <div className="flex items-center gap-3">
                      <button className={btnGhost} onClick={() => setEdge({ from: selEdge.to, to: selEdge.from })}>⇄ Reverse</button>
                      <button className={btnGhost} onClick={() => { if (sel?.type === "edge") setLay((l) => { const o = { ...l.labelOff }; delete o[sel.i]; return { ...l, labelOff: o }; }); }}>Reset label spot</button>
                    </div>
                    <button className="text-[12px] text-[#b91c1c] hover:underline" onClick={removeSel}>Delete connection</button>
                  </>
                ) : (
                  <>
                    <div className={label}>Exhibit text</div>
                    <div><div className={small}>Title</div><input className={inp} value={spec.title} onChange={(e) => setSpecRaw({ ...spec, title: e.target.value })} /></div>
                    <div><div className={small}>Subtitle</div><input className={inp} value={spec.subtitle} onChange={(e) => setSpecRaw({ ...spec, subtitle: e.target.value })} /></div>
                    <div><div className={small}>Takeaway</div><textarea rows={3} className={`${inp} h-auto py-1.5`} value={spec.takeaway} onChange={(e) => setSpecRaw({ ...spec, takeaway: e.target.value })} /></div>
                    <div><div className={small}>Source</div><input className={inp} value={spec.source} onChange={(e) => setSpecRaw({ ...spec, source: e.target.value })} /></div>
                    {spec.kind === "bridge" && (
                      <div className="space-y-1.5">
                        <div className={small}>Bridge steps</div>
                        {spec.bridge.map((b, i) => (
                          <div key={i} className="flex gap-1.5">
                            <input className={`${inp} flex-1`} value={b.label} onChange={(e) => setSpecRaw({ ...spec, bridge: spec.bridge.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
                            <input className={`${inp} w-20`} type="number" value={b.value} disabled={b.kind === "subtotal" || b.kind === "end"}
                              onChange={(e) => setSpecRaw({ ...spec, bridge: spec.bridge.map((x, j) => (j === i ? { ...x, value: +e.target.value } : x)) })} />
                            <button className="text-[#9ca3af] hover:text-[#b91c1c]" onClick={() => setSpecRaw({ ...spec, bridge: spec.bridge.filter((_, j) => j !== i) })}>✕</button>
                          </div>
                        ))}
                        <button className="text-[12px] text-[#2f6fde]" onClick={() => {
                          const endAt = spec.bridge.findIndex((b) => b.kind === "end");
                          const nb = [...spec.bridge]; nb.splice(endAt < 0 ? nb.length : endAt, 0, { label: "New driver", value: 0, kind: "delta" });
                          setSpecRaw({ ...spec, bridge: nb });
                        }}>＋ Add driver</button>
                      </div>
                    )}
                    {spec.kind === "market_map" && (
                      <div className="space-y-2">
                        <div className={small}>Segments — one player per line, “Name — detail”</div>
                        {spec.groups.map((g, i) => (
                          <div key={i} className="space-y-1">
                            <div className="flex gap-1.5">
                              <input className={`${inp} flex-1 font-semibold`} value={g.name} onChange={(e) => setSpecRaw({ ...spec, groups: spec.groups.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                              <button className="text-[#9ca3af] hover:text-[#b91c1c]" onClick={() => setSpecRaw({ ...spec, groups: spec.groups.filter((_, j) => j !== i) })}>✕</button>
                            </div>
                            <textarea rows={Math.min(8, g.items.length + 1)} className={`${inp} h-auto py-1.5 font-mono text-[11.5px]`}
                              defaultValue={g.items.map((it) => (it.sub ? `${it.label} — ${it.sub}` : it.label)).join("\n")}
                              onBlur={(e) => setSpecRaw({ ...spec, groups: spec.groups.map((x, j) => (j === i ? { ...x, items: e.target.value.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const [a, ...b] = l.split(/\s+[—–-]\s+/); return { label: a, sub: b.join(" — ") || undefined }; }) } : x)) })} />
                          </div>
                        ))}
                        <button className="text-[12px] text-[#2f6fde]" onClick={() => setSpecRaw({ ...spec, groups: [...spec.groups, { name: "New segment", items: [] }] })}>＋ Add segment</button>
                      </div>
                    )}
                    {isGraph && <div className="text-[11.5px] leading-snug text-[#9ca3af]">Click a box or an arrow in the diagram to edit it.</div>}
                  </>
                )}
              </div>
            </div>

            <div className={`${card} flex flex-wrap items-center gap-2 px-4 py-3`}>
              <span className={`${label} mr-1`}>Export</span>
              <button className={btnGhost} onClick={() => clean(() => ref.current && exportPNG(ref.current, spec.title))}>PNG (3×)</button>
              <button className={btnGhost} onClick={() => clean(() => ref.current && copyPNG(ref.current))}>Copy image</button>
              <button className={btnGhost} onClick={() => clean(() => ref.current && exportSVG(ref.current, spec.title))}>SVG</button>
              <button className={btnGhost} onClick={() => exportFlowJSON({ ...spec, layout: lay } as FlowSpec)}>Save editable (.json)</button>
              {docInfo && <span className="ml-auto text-[11px] text-[#9ca3af]">Read {docInfo.pages ? `${docInfo.pages} pages, ` : ""}{Math.round(docInfo.chars / 1000)}k characters</span>}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function GraphBuilderPage() {
  const [tab, setTab] = useState<Tab>("studio");
  const [styleId, setStyleId] = useLocal<HouseStyle>("gb.style", "crossasset");
  const [branding, setBranding] = useLocal<Branding>("gb.branding", { show: true, author: "Yulian Syrotych", tagline: "Yulian Syrotych × CrossAsset", showLogo: true });
  const [custom, setCustom] = useState<CustomDataset[]>([]);
  const [usage, setUsage] = useState<Usage[]>([]);
  const addUsage = useCallback((u: Usage[]) => setUsage((x) => [...x, ...u]), []);
  const [brandOpen, setBrandOpen] = useState(false);
  const [chartSeed, setChartSeed] = useState<{ idea: string; n: number } | null>(null);
  const [studioMode, setStudioMode] = useLocal<"live" | "free">("gb.studioMode", "live");
  const [freeSeed, setFreeSeed] = useState<{ spec?: FreeSpec; text?: string; n: number } | null>(null);
  // Hand-off from the Notes Generator: a FreeSpec (chart exactly what the note says) or a live-data idea.
  const sendToChart = useCallback((x: string | { spec?: FreeSpec; text?: string }) => {
    if (typeof x === "string") { setChartSeed((s) => ({ idea: x, n: (s?.n ?? 0) + 1 })); setStudioMode("live"); }
    else { setFreeSeed((s) => ({ ...x, n: (s?.n ?? 0) + 1 })); setStudioMode("free"); }
    setTab("studio"); window.scrollTo({ top: 0, behavior: "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="mx-auto max-w-[1600px]">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight text-[#0c1b38]">Graph Builder</h1>
          <p className="mt-1 text-[13.5px] text-[#6b7280]">Institutional exhibits from live market data — verified series, honest comparisons, publication formatting.</p>
        </div>
        <div className="flex items-center gap-3">
          <UsageNote usage={usage} />
          <div className="relative">
            <button onClick={() => setBrandOpen(!brandOpen)} className={btnGhost}>Branding {branding.show ? "on" : "off"}</button>
            {brandOpen && (
              <div className="absolute right-0 z-30 mt-1 w-72 space-y-2.5 rounded-xl border border-[#e5e7eb] bg-white p-4 shadow-xl">
                <Toggle on={branding.show} onChange={(show) => setBranding({ ...branding, show })}>Show footer</Toggle>
                <Toggle on={branding.showLogo} onChange={(showLogo) => setBranding({ ...branding, showLogo })}>CrossAsset mark</Toggle>
                <input value={branding.tagline} onChange={(e) => setBranding({ ...branding, tagline: e.target.value })} className="h-8 w-full rounded-lg border border-[#e5e7eb] px-2 text-[12.5px]" />
                <button onClick={() => setBrandOpen(false)} className="text-[12px] text-[#2f6fde]">Done</button>
              </div>
            )}
          </div>
          <Seg value={tab} onChange={setTab} options={[{ id: "studio", label: "AI Chart Studio" }, { id: "excel", label: "Excel Charts" }, { id: "flows", label: "Logic Maps" }, { id: "substack", label: "Substack Studio" }, { id: "notes", label: "Notes Generator" }]} />
        </div>
      </header>
      <div className={tab === "studio" ? "" : "hidden"}>
        <div className="mb-4 flex items-center gap-3">
          <Seg value={studioMode} onChange={setStudioMode} options={[{ id: "live", label: "Live market data" }, { id: "free", label: "Free-form (from text)" }]} />
          <span className="text-[12px] text-[#6b7280]">{studioMode === "live" ? "Verified series from Yahoo / FRED, Python analysis, sell-side commentary." : "Chart exactly the numbers in a note, table or sentence. Tickers + a period pull real history."}</span>
        </div>
        <div className={studioMode === "live" ? "" : "hidden"}><Studio branding={branding} styleId={styleId} setStyleId={setStyleId} custom={custom} setCustom={setCustom} addUsage={addUsage} seed={chartSeed} /></div>
        <div className={studioMode === "free" ? "" : "hidden"}><FreeformStudio brand={branding} addUsage={addUsage} seed={freeSeed} /></div>
      </div>
      <div className={tab === "excel" ? "" : "hidden"}><ExcelTab custom={custom} setCustom={setCustom} /></div>
      <div className={tab === "flows" ? "" : "hidden"}><FlowsTab branding={branding} addUsage={addUsage} active={tab === "flows"} /></div>
      <div className={tab === "substack" ? "" : "hidden"}><SubstackStudio branding={branding} active={tab === "substack"} /></div>
      <div className={tab === "notes" ? "" : "hidden"}><NotesGenerator active={tab === "notes"} onChart={sendToChart} brand={branding} /></div>
    </div>
  );
}
