"use client";

// Free-form Chart Studio: chart exactly what a Note (or any text/table) says. The model extracts the numbers
// into a spec; everything after that is direct manipulation: data grid, type, labels, highlight, benchmark,
// plain-English edits. Live tickers are fetched for real when a time series is needed.

import { useEffect, useRef, useState } from "react";
import FreeChart from "./FreeChart";
import { copyPNG, exportPNG, exportSVG } from "@/lib/graphs/exporters";
import { FREE_TYPES, emptySpec, type FreeSpec, type FreeUnit } from "@/lib/graphs/freeform-types";
import type { Brand } from "@/components/substack/figures";

interface Usage { model: string; input: number; output: number; usd: number }
const card = "bg-white border border-[#e5e7eb] rounded-xl";
const lbl = "text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6b7280]";
const btn = "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 h-8 text-[13px] font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed";
const btnPrimary = `${btn} bg-[#0c1b38] text-white hover:bg-[#1a2d55]`;
const btnGhost = `${btn} border border-[#e5e7eb] bg-white text-[#0c1b38] hover:bg-[#f3f4f6]`;
const inp = "h-8 w-full rounded-lg border border-[#e5e7eb] px-2 text-[12.5px] outline-none focus:border-[#2f6fde]";

// Examples use figures from the published articles, or live tickers, so nothing here is invented.
const EXAMPLES = [
  "$10,000 invested in November 2016 grew to $39,164 in the US (SPY) and $26,234 in Europe (EXSA.DE, in USD). CAGR 14.63% vs 10.13%.",
  "Information technology is roughly 35% of the US index but just 8% of the European one (Nov 2026 ETF holdings).",
  "Lilly's revenue grew 39% in Q3 versus 6% for Novo Nordisk.",
  "VIX vs the S&P 500 since 2022, real data",
  "Bitcoin, gold and the S&P 500 rebased to 100 since January 2026",
];

async function call(body: Record<string, unknown>) {
  const r = await fetch("/api/graphs/freeform", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j as { spec: FreeSpec; usage?: Usage[] };
}

export default function FreeformStudio({ brand, addUsage, seed }: { brand: Brand; addUsage: (u: Usage[]) => void; seed?: { spec?: FreeSpec; text?: string; n: number } | null }) {
  const [text, setText] = useState("");
  const [hint, setHint] = useState("");
  const [spec, setSpecRaw] = useState<FreeSpec | null>(null);
  const [hist, setHist] = useState<FreeSpec[]>([]);
  const [busy, setBusy] = useState(""); const [err, setErr] = useState("");
  const [instr, setInstr] = useState("");
  const [notes, setNotes] = useState(true);
  const [num, setNum] = useState("");
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const setSpec = (s: FreeSpec, undoable = true) => { if (spec && undoable) setHist((h) => [...h.slice(-40), spec]); setSpecRaw(s); };

  const build = async (t = text) => {
    if (!t.trim()) return;
    setText(t); setBusy("build"); setErr("");
    try { const r = await call({ action: "build", text: t, hint }); addUsage(r.usage ?? []); setSpec(r.spec); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(""); }
  };
  const refine = async () => {
    if (!spec || !instr.trim()) return;
    setBusy("refine"); setErr("");
    try { const r = await call({ action: "refine", spec, instruction: instr }); addUsage(r.usage ?? []); setSpec(r.spec); setInstr(""); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(""); }
  };

  const lastSeed = useRef(0);
  useEffect(() => {
    if (!seed || seed.n === lastSeed.current) return;
    lastSeed.current = seed.n;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (seed.spec) { setSpecRaw(seed.spec); setHist([]); if (seed.text) setText(seed.text); }
    else if (seed.text) build(seed.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed]);

  const s = spec;
  const upd = (patch: Partial<FreeSpec>) => s && setSpec({ ...s, ...patch });
  const setCell = (si: number, i: number, v: string) => {
    if (!s) return;
    const x = v.trim() === "" ? null : Number(v.replace("−", "-").replace(/[,%$x]/g, ""));
    upd({ series: s.series.map((z, j) => (j === si ? { ...z, values: s.labels.map((_, k) => (k === i ? (x != null && isFinite(x) ? x : null) : z.values[k] ?? null)) } : z)) });
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[400px_1fr]">
      <div className="space-y-4">
        <section className={`${card} p-4`}>
          <div className={lbl}>Paste a note, a table, or describe the chart</div>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={7} placeholder="Numbers in the text are charted exactly as written. Mention tickers + a period (e.g. 'VIX vs S&P 500 since 2022') to pull real price history."
            className="mt-2 w-full rounded-lg border border-[#e5e7eb] p-2.5 text-[13px] outline-none focus:border-[#2f6fde]" />
          <input value={hint} onChange={(e) => setHint(e.target.value)} placeholder="Optional: ‘horizontal bars, highlight Apple and Alphabet’" className={`${inp} mt-2`} />
          <div className="mt-2 flex items-center justify-between">
            <button className={btnPrimary} disabled={!text.trim() || !!busy} onClick={() => build()}>{busy === "build" ? "Building…" : spec ? "Rebuild from text" : "Build chart"}</button>
            <button className={btnGhost} onClick={() => { setSpec(emptySpec()); }}>Start blank</button>
          </div>
          <div className="mt-3 space-y-1">
            {EXAMPLES.map((e) => <button key={e} onClick={() => build(e)} disabled={!!busy} className="block w-full truncate rounded-md px-2 py-1 text-left text-[11.5px] text-[#475569] hover:bg-[#f3f4f6]">{e}</button>)}
          </div>
        </section>

        {s && (
          <section className={`${card} space-y-3 p-4`}>
            <div className="flex items-center justify-between"><div className={lbl}>Edit</div>
              <button className="text-[12px] text-[#2f6fde] disabled:opacity-40" disabled={!hist.length} onClick={() => { const p = hist.at(-1); if (p) { setSpecRaw(p); setHist((h) => h.slice(0, -1)); } }}>Undo</button></div>
            <div className="flex flex-wrap gap-1">{FREE_TYPES.map((t) => <button key={t.id} onClick={() => upd({ type: t.id })} className={`rounded-md border px-2 py-0.5 text-[11.5px] ${s.type === t.id ? "border-[#0c1b38] bg-[#0c1b38] text-white" : "border-[#e5e7eb]"}`}>{t.label}</button>)}</div>
            <input value={s.title} onChange={(e) => upd({ title: e.target.value })} placeholder="Title (the takeaway)" className={inp} />
            <input value={s.subtitle} onChange={(e) => upd({ subtitle: e.target.value })} placeholder="Subtitle (measure, units, date)" className={inp} />
            <input value={s.source} onChange={(e) => upd({ source: e.target.value })} placeholder="Source" className={inp} />
            <div className="grid grid-cols-4 gap-2 text-[11.5px]">
              <label>Unit<select value={s.unit} onChange={(e) => upd({ unit: e.target.value as FreeUnit })} className={inp}>{["%", "$", "x", "bp", "pp", ""].map((u) => <option key={u} value={u}>{u || "none"}</option>)}</select></label>
              <label>Decimals<input type="number" min={0} max={4} value={s.decimals} onChange={(e) => upd({ decimals: Number(e.target.value) })} className={inp} /></label>
              <label>Sort<select value={s.sort} onChange={(e) => upd({ sort: e.target.value as FreeSpec["sort"] })} className={inp}><option value="none">as is</option><option value="desc">high→low</option><option value="asc">low→high</option></select></label>
              <label>Exhibit #<input value={num} onChange={(e) => setNum(e.target.value)} className={inp} /></label>
              <label className="col-span-2">Benchmark line<input value={s.refLine ?? ""} onChange={(e) => upd({ refLine: e.target.value === "" ? null : Number(e.target.value) })} className={inp} /></label>
              <label className="col-span-2">Benchmark label<input value={s.refLabel} onChange={(e) => upd({ refLabel: e.target.value })} className={inp} /></label>
            </div>
            {s.market ? (
              <div className="rounded-lg bg-[#f8fafc] p-2.5 text-[12px]">
                Live data: {s.market.refs.join(", ")} from
                <input type="date" value={s.market.start} onChange={(e) => upd({ market: { ...s.market!, start: e.target.value } })} className="mx-1 rounded border border-[#e5e7eb] px-1" />
                <select value={s.market.transform} onChange={(e) => upd({ market: { ...s.market!, transform: e.target.value as "level" } })} className="rounded border border-[#e5e7eb] px-1"><option value="level">level</option><option value="rebase100">rebased 100</option><option value="pct">% change</option></select>
                <button className="ml-2 text-[#2f6fde]" disabled={!!busy} onClick={async () => { setBusy("resolve"); try { setSpec((await call({ action: "resolve", spec: s })).spec); } catch (e) { setErr(String(e)); } finally { setBusy(""); } }}>{busy === "resolve" ? "Fetching…" : "Refetch"}</button>
              </div>
            ) : (
              <div className="max-h-[300px] overflow-auto rounded-lg border border-[#e5e7eb]">
                <table className="w-full text-[12px]">
                  <thead className="sticky top-0 bg-[#f9fafb]"><tr><th className="p-1 text-left">Label</th>{s.series.map((x, si) => <th key={si} className="p-1"><input value={x.name} placeholder={`Series ${si + 1}`} onChange={(e) => upd({ series: s.series.map((z, j) => (j === si ? { ...z, name: e.target.value } : z)) })} className="w-full rounded border border-transparent bg-transparent px-1 font-semibold hover:border-[#e5e7eb]" /></th>)}
                    <th className="w-14 p-1"><button className="text-[#2f6fde]" onClick={() => upd({ series: [...s.series, { name: "", values: s.labels.map(() => null) }] })}>+col</button></th></tr></thead>
                  <tbody>{s.labels.map((l, i) => (
                    <tr key={i} className="border-t border-[#f1f5f9]">
                      <td className="p-0.5"><input value={l} onChange={(e) => upd({ labels: s.labels.map((x, k) => (k === i ? e.target.value : x)) })} className="w-full rounded px-1 py-0.5 hover:bg-[#f9fafb]" /></td>
                      {s.series.map((x, si) => <td key={si} className="p-0.5"><input defaultValue={x.values[i] ?? ""} key={`${i}-${si}-${x.values[i]}`} onBlur={(e) => setCell(si, i, e.target.value)} className="w-full rounded px-1 py-0.5 text-right tabular-nums hover:bg-[#f9fafb]" /></td>)}
                      <td className="p-0.5 text-center">
                        <button title="Highlight" className={`mr-1 ${s.highlight.includes(l) ? "text-[#0c1b38]" : "text-[#d1d5db]"}`} onClick={() => upd({ highlight: s.highlight.includes(l) ? s.highlight.filter((x) => x !== l) : [...s.highlight, l] })}>★</button>
                        <button className="text-[#9ca3af] hover:text-[#b91c1c]" onClick={() => upd({ labels: s.labels.filter((_, k) => k !== i), series: s.series.map((z) => ({ ...z, values: z.values.filter((_, k) => k !== i) })) })}>×</button></td>
                    </tr>))}
                  </tbody>
                </table>
                <button className="w-full border-t border-[#f1f5f9] py-1 text-[12px] text-[#2f6fde]" onClick={() => upd({ labels: [...s.labels, `Item ${s.labels.length + 1}`], series: s.series.map((z) => ({ ...z, values: [...s.labels.map((_, k) => z.values[k] ?? null), null] })) })}>+ row</button>
              </div>
            )}
          </section>
        )}
      </div>

      <div className="min-w-0 space-y-3">
        {err && <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[12.5px] text-[#991b1b]">{err} <button className="ml-2" onClick={() => setErr("")}>×</button></div>}
        {s ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex gap-1 rounded-lg bg-[#f3f4f6] p-0.5">{([[true, "Notes · large type"], [false, "Article"]] as const).map(([v, t]) => <button key={t} onClick={() => setNotes(v)} className={`rounded-md px-2.5 py-1 text-[12px] ${notes === v ? "bg-white font-medium shadow-sm" : "text-[#6b7280]"}`}>{t}</button>)}</div>
              <button className={btnGhost} onClick={async () => { if (ref.current) { await copyPNG(ref.current); setCopied(true); setTimeout(() => setCopied(false), 1500); } }}>{copied ? "Copied" : "Copy PNG"}</button>
              <button className={btnGhost} onClick={() => ref.current && exportPNG(ref.current, s.title || "chart")}>Download PNG</button>
              <button className={btnGhost} onClick={() => ref.current && exportSVG(ref.current, s.title || "chart")}>SVG</button>
            </div>
            <div className={`${card} overflow-auto p-4`}><div className="inline-block shadow-[0_1px_8px_rgba(0,0,0,0.06)]"><FreeChart ref={ref} spec={s} brand={brand} notes={notes} num={num} /></div></div>
            <div className="flex gap-2">
              <input value={instr} onChange={(e) => setInstr(e.target.value)} onKeyDown={(e) => e.key === "Enter" && refine()} placeholder="Edit in plain English: ‘make it columns’, ‘add a line at the S&P’s 6.4%’, ‘show the difference vs the index’…" className={`${inp} h-9 flex-1`} />
              <button className={btnPrimary} disabled={!instr.trim() || !!busy} onClick={refine}>{busy === "refine" ? "Editing…" : "Apply"}</button>
            </div>
          </>
        ) : (
          <div className={`${card} flex h-[420px] flex-col items-center justify-center gap-2 text-center text-[13px] text-[#6b7280]`}>
            <div className="text-[15px] font-medium text-[#0c1b38]">Chart exactly what you wrote</div>
            Paste a Note, an earnings table or a sentence with numbers. No data source lookup needed: the numbers you give are the numbers it charts.
          </div>
        )}
      </div>
    </div>
  );
}
