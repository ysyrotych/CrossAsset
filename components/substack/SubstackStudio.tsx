"use client";

// Substack Studio: every figure, formula card, cover and promotional Note for an article, in one house style.
// Figures export at 2× (1456px wide, Substack's full-width size) or copy straight to the clipboard for pasting
// into the Substack editor. Hypothetical figures compute from their stated assumptions; empirical ones from real data.

import { forwardRef, useEffect, useMemo, useRef, useState } from "react";
import { computeEmpirical, DEFAULT_CFG, refsFor, type EmpCfg, type Empirical, type RawSeries } from "@/lib/substack/empirical";
import { ANIM_SECONDS, Cover, COVER_PALETTES, COVER_STYLES, Format, FORMULAS, NoteCard, RENDER, type Brand, type Params } from "./figures";

interface Field { k: string; label: string; hint?: string }
interface FigDef { id: string; render: string; chapter: string; num: string; title: string; subtitle?: string; note?: string; kind: "hypo" | "data" | "cover" | "note" | "formula" | "image" | "anim"; params?: Params; fields?: Field[] }

const F = (k: string, label: string, hint?: string): Field => ({ k, label, hint });
const FIGS: FigDef[] = [
  { id: "cover", render: "cover", chapter: "Publication", num: "", title: "Article cover", kind: "cover", fields: [] },
  { id: "note", render: "note", chapter: "Publication", num: "", title: "Substack Note (promo, 4:5)", kind: "note", fields: [F("kicker", "Kicker"), F("line1", "Line 1"), F("line2", "Line 2"), F("footer", "Footer")] },
  { id: "f1", render: "f1", chapter: "1 · Diversification", num: "1", title: "Same allocation, different exposure", subtitle: "Two $100,000 portfolios, five holdings each at 20%", kind: "hypo", fields: [F("tech", "Tech tickers"), F("techLabels", "Tech names"), F("cross", "Cross-asset tickers"), F("crossLabels", "Cross-asset names")] },
  { id: "f2", render: "f2", chapter: "1 · Diversification", num: "2", title: "What correlation looks like", subtitle: "Identical axes; each dot is one day's pair of returns (standardized)", kind: "hypo", fields: [F("rhos", "Target ρ (3)", "0.9, 0, -0.9"), F("n", "Points per panel"), F("seed", "Random seed"), F("labels", "Panel titles")] },
  { id: "f3", render: "f3", chapter: "1 · Diversification", num: "3", title: "Two positions, one economic bet", subtitle: "1908: long the automobile maker, short the carriage maker, and adoption disappoints", kind: "hypo", fields: [F("carName", "Long company"), F("carriageName", "Short company")] },
  { id: "f3g", render: "f3g", chapter: "1 · Diversification", num: "3", title: "Two positions, one economic bet", subtitle: "1908: long the automobile maker, short the carriage maker, and adoption disappoints", kind: "anim", fields: [F("carName", "Long company"), F("carriageName", "Short company"), F("notional", "Notional each side ($)")] },
  { id: "f4", render: "f4", chapter: "1 · Diversification", num: "4", title: "When negative correlation increases risk", kind: "hypo", fields: [F("notional", "Notional each side ($)"), F("vol", "Asset volatility (%)"), F("rhos", "Correlations")] },
  { id: "f5", render: "f5", chapter: "1 · Diversification", num: "5", title: "One cluster versus five drivers", kind: "data", fields: [] },
  { id: "f6", render: "f6", chapter: "2 · Mathematics of risk", num: "6", title: "How correlation limits diversification", kind: "hypo", fields: [F("vol", "Asset volatility (%)"), F("ns", "Holdings curves", "5, 10, 20, 50")] },
  { id: "f7", render: "f7", chapter: "2 · Mathematics of risk", num: "7", title: "The diminishing benefits of diversification", kind: "hypo", fields: [F("vol", "Asset volatility (%)"), F("rhos", "Correlation curves"), F("maxN", "Max holdings")] },
  { id: "f8", render: "f8", chapter: "2 · Mathematics of risk", num: "8", title: "Nvidia's market beta", kind: "data", fields: [] },
  { id: "f9", render: "f9", chapter: "2 · Mathematics of risk", num: "9", title: "How beta changes the interpretation of returns", kind: "hypo", fields: [F("categories", "Categories"), F("weights", "Weights (%)"), F("betas", "Betas"), F("portfolio", "Portfolio return (±%)"), F("mktUp", "Market rally (%)"), F("mktDown", "Market decline (%)")] },
  { id: "f10", render: "f10", chapter: "2 · Mathematics of risk", num: "10", title: "Equal capital does not mean equal risk", kind: "hypo", fields: [F("volA", "Asset A vol (%)"), F("volB", "Asset B vol (%)"), F("weightA", "Weight A (%)"), F("rho", "Correlation")] },
  { id: "f11", render: "f11", chapter: "2 · Mathematics of risk", num: "11", title: "Capital weights versus historical risk contributions", kind: "data", fields: [] },
  { id: "f12", render: "f12", chapter: "3 · Performance & downside", num: "12", title: "Higher returns, lower Sharpe ratio", kind: "hypo", fields: [F("retA", "A return (%)"), F("volA", "A volatility (%)"), F("retB", "B return (%)"), F("volB", "B volatility (%)"), F("rf", "Risk-free (%)")] },
  { id: "f13", render: "f13", chapter: "3 · Performance & downside", num: "13", title: "Sharpe versus Sortino", kind: "hypo", fields: [F("returns", "Monthly returns (%)"), F("target", "Target (%)")] },
  { id: "f14", render: "f14", chapter: "3 · Performance & downside", num: "14", title: "What lies beyond VaR?", kind: "hypo", fields: [F("scenarios", "Scenario P&L ($)", "20 values"), F("confidence", "Confidence (%)")] },
  { id: "f15", render: "f15", chapter: "3 · Performance & downside", num: "15", title: "Identical VaR, different Expected Shortfall", kind: "hypo", fields: [F("var", "95% VaR ($)")] },
  { id: "f16", render: "f16", chapter: "4 · Real portfolios", num: "16", title: "Correlations are not permanent", kind: "data", fields: [] },
  { id: "f17", render: "f17", chapter: "4 · Real portfolios", num: "17", title: "Complete portfolio comparison", kind: "data", fields: [F("capital", "Starting capital ($)")] },
  { id: "f18", render: "f18", chapter: "4 · Real portfolios", num: "18", title: "Diversification in practice", kind: "data", fields: [] },
  { id: "f19", render: "f19", chapter: "4 · Real portfolios", num: "19", title: "CrossAsset portfolio analytics", subtitle: "The same technology portfolio, analysed in the free CrossAsset app", kind: "image", fields: [F("url", "Address bar text")] },
  { id: "t1", render: "t1", chapter: "Tables", num: "", title: "Long-short P&L volatility under three correlation assumptions", kind: "hypo", fields: [F("notional", "Notional each side ($)"), F("vol", "Asset volatility (%)"), F("rhos", "Correlations")] },
  { id: "t7", render: "t7", chapter: "Tables", num: "", title: "From two investments to twenty and beyond", kind: "hypo", fields: [F("ns", "Holdings")] },
  { id: "t2", render: "t2", chapter: "Tables", num: "", title: "Twenty stocks, 30% volatility each: correlation decides the rest", kind: "hypo", fields: [F("n", "Holdings"), F("vol", "Asset volatility (%)"), F("rhos", "Correlations")] },
  { id: "t3", render: "t3", chapter: "Tables", num: "", title: "A portfolio beta of 2.08, built from four categories", kind: "hypo", fields: [F("categories", "Categories"), F("weights", "Weights (%)"), F("betas", "Betas")] },
  { id: "t4", render: "t4", chapter: "Tables", num: "", title: "Three times the return, a lower Sharpe ratio", kind: "hypo", fields: [F("retA", "A return (%)"), F("volA", "A volatility (%)"), F("retB", "B return (%)"), F("volB", "B volatility (%)"), F("rf", "Risk-free (%)")] },
  { id: "t5", render: "t5", chapter: "Tables", num: "", title: "Sharpe and Sortino, step by step", kind: "hypo", fields: [F("returns", "Monthly returns (%)"), F("target", "Target (%)")] },
  { id: "t6", render: "t6", chapter: "Tables", num: "", title: "From scenarios to VaR and Expected Shortfall", kind: "hypo", fields: [F("scenarios", "Scenario P&L ($)"), F("confidence", "Confidence (%)")] },
  ...FORMULAS.map((x): FigDef => ({ id: `eq-${x.id}`, render: "formula", chapter: "Formula cards", num: "", title: x.name, kind: "formula", params: { preset: x.id }, fields: [F("tex", "Custom LaTeX (optional)", "overrides the preset")] })),
];

type Over = Record<string, { title?: string; subtitle?: string; note?: string; num?: string; params?: Params }>;
function useLocal<T>(key: string, init: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(init);
  // Hydrate after mount (the server render has no storage).
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { try { const s = localStorage.getItem(key); if (s) setV(JSON.parse(s)); } catch { /* ignore */ } }, [key]);
  return [v, (x: T) => { setV(x); try { localStorage.setItem(key, JSON.stringify(x)); } catch {} }];
}
// Parameters for a figure: defaults, the empirical config, then the user's saved overrides.
function paramsFor(d: FigDef, cfg: EmpCfg, over: Over): Params {
  const base: Params = { ...(d.params ?? {}) };
  if (d.render === "f1" || d.render === "f5" || d.render === "f11" || d.render === "cover") { base.tech = cfg.tech.join(", "); base.cross = cfg.cross.join(", "); }
  if (d.render === "f8") { base.stock = cfg.betaStock; base.bench = cfg.bench; }
  if (d.render === "f16") { base.bench = cfg.bench; base.bond = cfg.bond; }
  if (d.render === "f17") base.bench = cfg.bench;
  return { ...base, ...(over[d.id]?.params ?? {}) };
}

// ── Studio figures elsewhere (Notes Generator): same renderer, same saved settings, Notes format ──
export const STUDIO_FIGS = FIGS.filter((f) => f.kind === "hypo" || f.kind === "data").map((f) => ({ id: f.id, title: f.title, num: f.num, data: f.kind === "data" }));
const rawCache = new Map<string, Promise<RawSeries[]>>();
const loadRaw = (cfg: EmpCfg) => {
  const key = JSON.stringify(refsFor(cfg));
  if (!rawCache.has(key)) rawCache.set(key, fetch("/api/graphs/daily", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refs: refsFor(cfg), start: "2002-01-01" }) })
    .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); return j.series as RawSeries[]; })
    .catch((e) => { rawCache.delete(key); throw e; }));
  return rawCache.get(key)!;
};
export const StudioFigure = forwardRef<HTMLDivElement, { id: string; brand: Brand; notes?: boolean }>(function StudioFigure({ id, brand, notes = true }, ref) {
  const [over] = useLocal<Over>("gb.ss.over", {});
  const [cfg] = useLocal<EmpCfg>("gb.ss.cfg", DEFAULT_CFG);
  const d = FIGS.find((f) => f.id === id);
  const [raw, setRaw] = useState<RawSeries[] | null>(null);
  const [err, setErr] = useState("");
  const needs = d?.kind === "data";
  useEffect(() => { if (!needs) return; let on = true; loadRaw(cfg).then((r) => on && setRaw(r)).catch((e) => on && setErr(e instanceof Error ? e.message : String(e))); return () => { on = false; }; }, [needs, cfg]);
  const emp = useMemo(() => { if (!raw) return null; try { return computeEmpirical(raw, cfg); } catch { return null; } }, [raw, cfg]);
  if (!d) return null;
  if (needs && !emp) return <div ref={ref} className="flex h-[300px] w-[728px] items-center justify-center bg-white text-[13px] text-[#6b7280]">{err || "Loading market data for this figure…"}</div>;
  const oo = over[d.id] ?? {}, R = RENDER[d.render];
  return (
    <div ref={ref} style={{ width: 728, background: "#fff" }}>
      <Format.Provider value={notes ? { k: 1.28, tall: 1.3 } : { k: 1, tall: 1 }}>
        <R p={paramsFor(d, cfg, over)} title={oo.title ?? d.title} subtitle={oo.subtitle ?? d.subtitle ?? ""} note={oo.note ?? d.note ?? ""} num={oo.num ?? d.num} brand={brand} emp={emp} image={null} />
      </Format.Provider>
    </div>
  );
});

const download = (blob: Blob, name: string) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "figure";
const fileName = (d: FigDef) => `${d.num ? `figure-${d.num.padStart(2, "0")}-` : ""}${slug(d.title)}`;

const card = "bg-white border border-[#e5e7eb] rounded-xl";
const label = "text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6b7280]";
const btn = "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 h-8 text-[13px] font-medium transition-colors disabled:opacity-40";
const btnPrimary = `${btn} bg-[#0c1b38] text-white hover:bg-[#1a2d55]`;
const btnGhost = `${btn} border border-[#e5e7eb] bg-white text-[#0c1b38] hover:bg-[#f3f4f6]`;
const input = "h-8 w-full rounded-lg border border-[#e5e7eb] px-2 text-[12.5px] outline-none focus:border-[#2f6fde]";

function csvFor(id: string, e: Empirical, cfg: EmpCfg): string | null {
  const d = (t: number) => new Date(t).toISOString().slice(0, 10);
  const mat = (names: string[], m: number[][]) => [["", ...names].join(","), ...m.map((r, i) => [names[i], ...r.map((v) => v.toFixed(4))].join(","))].join("\n");
  if (id === "f5") return `Technology,${d(e.from)} to ${d(e.to)}\n${mat(cfg.tech, e.techCorr)}\n\nCross-asset\n${mat(cfg.cross, e.crossCorr)}`;
  if (id === "f8") return `stock,bench,from,to,alpha_daily,beta,r2,n\n${cfg.betaStock},${cfg.bench},${d(e.from)},${d(e.to)},${e.beta.alpha},${e.beta.beta},${e.beta.r2},${e.beta.n}`;
  if (id === "f11") return ["portfolio,asset,capital_weight,risk_contribution", ...cfg.tech.map((n, i) => `Technology,${n},0.2,${e.techRC[i]}`), ...cfg.cross.map((n, i) => `Cross-asset,${n},0.2,${e.crossRC[i]}`)].join("\n");
  if (id === "f16") return ["month_end,rolling_12m_corr", ...e.roll.t.map((t, i) => `${d(t)},${e.roll.v[i] ?? ""}`)].join("\n");
  if (id === "f17") { const k = ["cum", "annGeo", "vol", "sharpe", "sortino", "beta", "maxDD", "var95", "es95"] as const; return ["metric,technology,cross_asset,benchmark", ...k.map((m) => `${m},${e.reports.tech[m]},${e.reports.cross[m]},${e.reports.bench[m]}`)].join("\n"); }
  if (id === "f18") return ["allocation," + e.sweep.map((s) => `vol_${s.hedge}`).join(","), ...e.sweep[0].pts.map((p, i) => [p.a, ...e.sweep.map((s) => s.pts[i].vol)].join(","))].join("\n");
  return null;
}

export default function SubstackStudio({ branding, active }: { branding: Brand; active: boolean }) {
  const [sel, setSel] = useState("f10");
  const [over, setOver] = useLocal<Over>("gb.ss.over", {});
  const [cfg, setCfg] = useLocal<EmpCfg>("gb.ss.cfg", DEFAULT_CFG);
  const [raw, setRaw] = useState<RawSeries[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadErr, setLoadErr] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [view, setView] = useState<"figure" | "article">("figure");
  const [fmt, setFmt] = useLocal<"article" | "notes">("gb.ss.fmt", "article");
  const [busy, setBusy] = useState("");
  const [animT, setAnimT] = useState(1);
  const [recording, setRecording] = useState(false);
  const [toast, setToast] = useState("");
  const figRef = useRef<HTMLDivElement>(null);
  const allRef = useRef<Record<string, HTMLDivElement | null>>({});
  const [exportAll, setExportAll] = useState(false);

  const load = async (c = cfg) => {
    setLoading(true); setLoadErr("");
    try {
      const r = await fetch("/api/graphs/daily", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refs: refsFor(c), start: "2002-01-01" }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error);
      setRaw(j.series);
    } catch (e) { setLoadErr(e instanceof Error ? e.message : String(e)); }
    finally { setLoading(false); }
  };
  const started = useRef(false);
  useEffect(() => { if (active && !started.current) { started.current = true; void load(); } }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  const { emp, empErr } = useMemo(() => {
    if (!raw) return { emp: null, empErr: "" };
    try { return { emp: computeEmpirical(raw, cfg), empErr: "" }; } catch (e) { return { emp: null, empErr: e instanceof Error ? e.message : String(e) }; }
  }, [raw, cfg]);

  const def = FIGS.find((f) => f.id === sel)!;
  const o = over[sel] ?? {};
  const paramsOf = (d: FigDef): Params => paramsFor(d, cfg, over);
  const setO = (patch: Over[string]) => setOver({ ...over, [sel]: { ...o, ...patch } });
  const setP = (k: string, v: string) => setO({ params: { ...(o.params ?? {}), [k]: v } });

  const render = (d: FigDef) => {
    const oo = over[d.id] ?? {}, p = paramsOf(d);
    if (d.render === "cover") return <Cover p={p} brand={branding} emp={emp} />;
    if (d.render === "note") return <NoteCard p={p} brand={branding} fig10={paramsOf(FIGS.find((x) => x.id === "f10")!)} />;
    const R = RENDER[d.render];
    return <Format.Provider value={fmt === "notes" ? { k: 1.28, tall: 1.3 } : { k: 1, tall: 1 }}><R t={d.kind === "anim" ? (d.id === sel && view === "figure" ? animT : 1) : undefined} p={p} title={oo.title ?? d.title} subtitle={oo.subtitle ?? d.subtitle ?? ""} note={oo.note ?? d.note ?? ""} num={oo.num ?? d.num} brand={branding} emp={emp} image={image} /></Format.Provider>;
  };

  // Live preview loop for animated figures (6 s cycle); paused while a GIF is being recorded.
  useEffect(() => {
    if (def.kind !== "anim" || view !== "figure" || recording) return;
    let raf = 0; const t0 = performance.now();
    const tick = (now: number) => { setAnimT(((now - t0) / (ANIM_SECONDS * 1000)) % 1); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); setAnimT(1); };
  }, [def.kind, view, recording]);
  const saveGif = async () => {
    if (!figRef.current) return; setBusy("gif"); setRecording(true);
    try {
      const [{ toCanvas }, { GIFEncoder, quantize, applyPalette }] = await Promise.all([import("html-to-image"), import("gifenc")]);
      // 20 fps; consecutive identical frames are merged into one longer frame to keep the file small.
      const fps = 20, frames = ANIM_SECONDS * fps, enc = GIFEncoder();
      let pending: { index: Uint8Array; palette: number[][]; w: number; h: number; delay: number } | null = null;
      const flush = () => { if (pending) enc.writeFrame(pending.index, pending.w, pending.h, { palette: pending.palette, delay: pending.delay }); };
      for (let i = 0; i < frames; i++) {
        setAnimT(i / frames);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const node = figRef.current.firstElementChild as HTMLElement;
        const cv = await toCanvas(node, { pixelRatio: 1.25, backgroundColor: "#ffffff", cacheBust: i === 0 });
        const { data, width, height } = cv.getContext("2d")!.getImageData(0, 0, cv.width, cv.height);
        const palette = quantize(data, 96), index = applyPalette(data, palette), delay = 1000 / fps;
        const same = pending && pending.w === width && pending.h === height && pending.index.length === index.length && pending.index.every((v, j) => v === index[j]) && pending.palette.length === palette.length;
        if (same) pending!.delay += delay; else { flush(); pending = { index, palette, w: width, h: height, delay }; }
      }
      if (pending) (pending as { delay: number }).delay += 1500;
      flush();
      enc.finish();
      download(new Blob([enc.bytes().slice().buffer], { type: "image/gif" }), `${fileName(def)}.gif`);
      flash("GIF saved. Drag it into the Substack editor.");
    } finally { setRecording(false); setBusy(""); }
  };

  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(""), 2200); };
  // Keep each figure's own background (the cover is navy); forcing white here washed it out.
  const png = async (node: HTMLElement) => { const { toBlob } = await import("html-to-image"); const bg = getComputedStyle(node).backgroundColor; return toBlob(node, { pixelRatio: 2, backgroundColor: bg && bg !== "rgba(0, 0, 0, 0)" ? bg : "#ffffff", cacheBust: true }); };
  const copy = async () => { if (!figRef.current) return; setBusy("copy"); try { const b = await png(figRef.current.firstElementChild as HTMLElement); if (b) { await navigator.clipboard.write([new ClipboardItem({ "image/png": b })]); flash("Copied — paste into the Substack editor (⌘V)"); } } catch (e) { flash(`Copy failed: ${e instanceof Error ? e.message : e}`); } finally { setBusy(""); } };
  const save = async () => { if (!figRef.current) return; setBusy("png"); try { const b = await png(figRef.current.firstElementChild as HTMLElement); if (b) download(b, `${fileName(def)}.png`); } finally { setBusy(""); } };
  const saveCsv = () => { if (!emp) return; const c = csvFor(sel, emp, cfg); if (c) download(new Blob([c], { type: "text/csv" }), `${fileName(def)}.csv`); };
  const zipAll = async () => {
    setBusy("zip"); setExportAll(true);
    await new Promise((r) => setTimeout(r, 400));
    try {
      const { zipSync, strToU8 } = await import("fflate");
      const files: Record<string, Uint8Array> = {};
      for (const d of FIGS) {
        const node = allRef.current[d.id]?.firstElementChild as HTMLElement | undefined;
        if (!node) continue;
        const b = await png(node); if (b) files[`${fileName(d)}.png`] = new Uint8Array(await b.arrayBuffer());
        if (emp) { const c = csvFor(d.id, emp, cfg); if (c) files[`data/${fileName(d)}.csv`] = strToU8(c); }
      }
      download(new Blob([zipSync(files).slice().buffer], { type: "application/zip" }), "substack-figures.zip");
      flash(`Exported ${Object.keys(files).length} files`);
    } finally { setExportAll(false); setBusy(""); }
  };

  const chapters = [...new Set(FIGS.map((f) => f.chapter))];
  const errSeries = (raw ?? []).filter((r) => r.error);

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[260px_minmax(0,1fr)_300px]">
      {/* left: figure list + data */}
      <aside className="space-y-4">
        <div className={`${card} p-3`}>
          <div className={`${label} mb-2 px-1`}>Article figures</div>
          <div className="max-h-[560px] space-y-3 overflow-auto pr-1">
            {chapters.map((ch) => (
              <div key={ch}>
                <div className="px-1 pb-1 text-[10.5px] font-semibold text-[#9ca3af]">{ch}</div>
                {FIGS.filter((f) => f.chapter === ch).map((f) => (
                  <button key={f.id} onClick={() => { setSel(f.id); setView("figure"); }} className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] ${sel === f.id ? "bg-[#eef3fc] text-[#0c1b38]" : "text-[#374151] hover:bg-[#f6f7f9]"}`}>
                    <span className="w-6 shrink-0 text-[11px] font-semibold text-[#2f6fde]">{f.num || (f.kind === "formula" ? "∑" : f.render.startsWith("t") ? "▦" : "★")}</span>
                    <span className="min-w-0 flex-1 truncate">{over[f.id]?.title ?? f.title}</span>
                    {f.kind === "data" && <span title="Real data" className={`h-1.5 w-1.5 shrink-0 rounded-full ${emp ? "bg-[#147a4f]" : "bg-[#d1d5db]"}`} />}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className={`${card} space-y-2 p-4`}>
          <div className={label}>Historical data</div>
          <div className="text-[11.5px] leading-snug text-[#6b7280]">Daily total returns (Yahoo adjusted closes, dividends reinvested) and the 3-month T-bill (FRED DTB3) for risk-free.</div>
          <label className="block text-[11.5px] text-[#374151]">Technology portfolio<input className={input} value={cfg.tech.join(", ")} onChange={(e) => setCfg({ ...cfg, tech: e.target.value.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean) })} /></label>
          <label className="block text-[11.5px] text-[#374151]">Cross-asset portfolio<input className={input} value={cfg.cross.join(", ")} onChange={(e) => setCfg({ ...cfg, cross: e.target.value.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean) })} /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-[11.5px] text-[#374151]">Start<input type="date" className={input} value={cfg.start} onChange={(e) => setCfg({ ...cfg, start: e.target.value })} /></label>
            <label className="block text-[11.5px] text-[#374151]">Beta stock<input className={input} value={cfg.betaStock} onChange={(e) => setCfg({ ...cfg, betaStock: e.target.value.trim().toUpperCase() })} /></label>
            <label className="block text-[11.5px] text-[#374151]">Benchmark<input className={input} value={cfg.bench} onChange={(e) => setCfg({ ...cfg, bench: e.target.value.trim().toUpperCase() })} /></label>
            <label className="block text-[11.5px] text-[#374151]">Bond (Fig 16)<input className={input} value={cfg.bond} onChange={(e) => setCfg({ ...cfg, bond: e.target.value.trim().toUpperCase() })} /></label>
          </div>
          <label className="block text-[11.5px] text-[#374151]">Diversifiers (Fig 18)<input className={input} value={cfg.hedges.join(", ")} onChange={(e) => setCfg({ ...cfg, hedges: e.target.value.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean) })} /></label>
          <button className={`${btnPrimary} w-full`} disabled={loading} onClick={() => load()}>{loading ? "Loading daily history…" : raw ? "Reload data" : "Load data"}</button>
          {emp && <div className="text-[11px] text-[#147a4f]">✓ {emp.nDays.toLocaleString("en-US")} common trading days, {new Date(emp.from).toISOString().slice(0, 10)} → {new Date(emp.to).toISOString().slice(0, 10)}</div>}
          {(loadErr || empErr || errSeries.length > 0) && <div className="rounded-lg bg-[#fff7ed] px-2 py-1.5 text-[11px] text-[#9a3412]">{loadErr || empErr} {errSeries.map((r) => `${r.ref}: ${r.error}`).join("; ")}</div>}
        </div>
      </aside>

      {/* center: canvas */}
      <section className="min-w-0 space-y-3">
        <div className={`${card} flex flex-wrap items-center gap-2 px-4 py-2.5`}>
          <div className="mr-auto flex gap-1 rounded-lg bg-[#f3f4f6] p-0.5">
            {(["figure", "article"] as const).map((v) => <button key={v} onClick={() => setView(v)} className={`rounded-md px-3 py-1 text-[12.5px] ${view === v ? "bg-white font-medium text-[#0c1b38] shadow-sm" : "text-[#6b7280]"}`}>{v === "figure" ? "Figure" : "Article preview"}</button>)}
          </div>
          {view === "figure" && <>
            <div className="flex gap-1 rounded-lg bg-[#f3f4f6] p-0.5" title="Notes: larger type and taller plots for the ~475px Notes feed">
              {(["article", "notes"] as const).map((v) => <button key={v} onClick={() => setFmt(v)} className={`rounded-md px-2.5 py-1 text-[12px] ${fmt === v ? "bg-white font-medium text-[#0c1b38] shadow-sm" : "text-[#6b7280]"}`}>{v === "article" ? "Article" : "Notes · large type"}</button>)}
            </div>
            <button className={btnPrimary} onClick={copy} disabled={!!busy}>{busy === "copy" ? "Copying…" : "Copy for Substack"}</button>
            <button className={btnGhost} onClick={save} disabled={!!busy}>PNG · {def.kind === "note" ? "1080×1350" : "1456px"}</button>
            {def.kind === "anim" && <button className={btnPrimary} onClick={saveGif} disabled={!!busy}>{busy === "gif" ? "Recording GIF…" : "GIF · animated"}</button>}
            {emp && csvFor(sel, emp, cfg) && <button className={btnGhost} onClick={saveCsv}>Data (CSV)</button>}
          </>}
          <button className={btnGhost} onClick={zipAll} disabled={!!busy}>{busy === "zip" ? "Rendering all…" : "Export all (ZIP)"}</button>
        </div>
        {toast && <div className="rounded-lg bg-[#ecfdf3] px-3 py-2 text-[12.5px] text-[#147a4f]">{toast}</div>}
        {view === "figure" ? (
          <div className="overflow-x-auto rounded-xl border border-[#e5e7eb] bg-[#f6f7f9] p-6">
            <div ref={figRef} className="mx-auto w-fit shadow-[0_1px_3px_rgba(12,27,56,0.08)]">{render(def)}</div>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#e5e7eb] bg-white py-8">
            <div className="mx-auto w-[728px] space-y-10">
              {FIGS.filter((f) => f.kind !== "formula" && !f.render.startsWith("t")).map((f) => <div key={f.id} className="cursor-pointer" onClick={() => { setSel(f.id); setView("figure"); }}>{render(f)}</div>)}
            </div>
          </div>
        )}
        <div className="text-[11.5px] leading-relaxed text-[#6b7280]">
          Substack: figures render at the 728px column width and export at 2× (1456px). “Copy for Substack” puts a full-resolution PNG on the clipboard — click into the post and paste. Hypothetical figures recompute from the assumptions on the right; data figures from the history on the left.
        </div>
      </section>

      {/* right: edit */}
      <aside className="space-y-4">
        <div className={`${card} space-y-2.5 p-4`}>
          <div className={label}>{def.kind === "cover" || def.kind === "note" ? def.title : "Text"}</div>
          {def.kind !== "cover" && def.kind !== "note" && <>
            <div className="grid grid-cols-[64px_1fr] gap-2">
              <label className="block text-[11.5px] text-[#374151]">Fig. no.<input className={input} value={o.num ?? def.num} onChange={(e) => setO({ num: e.target.value })} /></label>
              <label className="block text-[11.5px] text-[#374151]">Title<input className={input} value={o.title ?? def.title} onChange={(e) => setO({ title: e.target.value })} /></label>
            </div>
            <label className="block text-[11.5px] text-[#374151]">Subtitle <span className="text-[#9ca3af]">(blank = auto, states the assumptions)</span><textarea rows={2} className={`${input} h-auto py-1.5`} value={o.subtitle ?? def.subtitle ?? ""} onChange={(e) => setO({ subtitle: e.target.value })} /></label>
            <label className="block text-[11.5px] text-[#374151]">Footnote<textarea rows={2} className={`${input} h-auto py-1.5`} value={o.note ?? def.note ?? ""} onChange={(e) => setO({ note: e.target.value })} /></label>
          </>}
          {(def.fields ?? []).length > 0 && <div className={`${label} pt-2`}>{def.kind === "hypo" ? "Assumptions" : "Settings"}</div>}
          {(def.fields ?? []).map((fl) => (
            <label key={fl.k} className="block text-[11.5px] text-[#374151]">{fl.label}{fl.hint && <span className="text-[#9ca3af]"> · {fl.hint}</span>}
              <input className={input} value={paramsOf(def)[fl.k] ?? ""} placeholder="default" onChange={(e) => setP(fl.k, e.target.value)} />
            </label>
          ))}
          {def.kind === "cover" && <>
            <div className="text-[11.5px] leading-relaxed text-[#6b7280]">Image only, no text (Substack adds the title). Drawn from the live correlation matrix once data loads.</div>
            <div className="grid grid-cols-2 gap-1.5">
              {COVER_STYLES.map((x) => { const on = (paramsOf(def).style || "gravity") === x.id; return <button key={x.id} title={x.name} onClick={() => setP("style", x.id)} className={`rounded-lg border px-2 py-1.5 text-left text-[12px] ${on ? "border-[#0c1b38] bg-[#0c1b38] text-white" : "border-[#e5e7eb] bg-white text-[#0c1b38] hover:bg-[#f3f4f6]"}`}><div className="font-semibold">{x.name.split(" — ")[0]}</div><div className={`text-[10.5px] leading-tight ${on ? "text-white/70" : "text-[#6b7280]"}`}>{x.name.split(" — ")[1]}</div></button>; })}
            </div>
            <div className="flex gap-1.5 pt-1">
              {COVER_PALETTES.map((x) => { const on = (paramsOf(def).palette || "ice") === x.id; const sw: Record<string, string> = { ice: "linear-gradient(135deg,#040b1c,#4f94ff)", ember: "linear-gradient(135deg,#090505,#ff6a1f)", acid: "linear-gradient(135deg,#030807,#2bff9e)", violet: "linear-gradient(135deg,#07040f,#ff3fb4)" }; return <button key={x.id} title={x.name} onClick={() => setP("palette", x.id)} className={`h-8 flex-1 rounded-lg ${on ? "ring-2 ring-[#2f6fde] ring-offset-1" : ""}`} style={{ background: sw[x.id] }} />; })}
            </div>
          </>}
          {def.kind === "formula" && (
            <label className="block text-[11.5px] text-[#374151]">Preset
              <select className={input} value={paramsOf(def).preset} onChange={(e) => setP("preset", e.target.value)}>{FORMULAS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
            </label>
          )}
          {def.kind === "image" && (
            <label className="block text-[11.5px] text-[#374151]">Screenshot
              <input type="file" accept="image/*" className="mt-1 block w-full text-[12px]" onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; const r = new FileReader(); r.onload = () => setImage(String(r.result)); r.readAsDataURL(f); }} />
            </label>
          )}
          {over[sel] && <button className="text-[12px] text-[#2f6fde] hover:underline" onClick={() => { const n = { ...over }; delete n[sel]; setOver(n); }}>Reset this figure to defaults</button>}
        </div>
        <div className={`${card} p-4 text-[11.5px] leading-relaxed text-[#6b7280]`}>
          <div className={`${label} mb-1.5`}>Accuracy</div>
          {def.kind === "data" ? "Computed in your browser from daily adjusted closes on common trading days only (no forward-fill), daily-rebalanced equal weights, sample statistics. Download the CSV to audit every number." :
            def.kind === "hypo" ? "Every number is computed from the assumptions above — change one and the chart, labels and callout update together." :
              def.kind === "formula" ? "Typeset with KaTeX (the same engine as most academic sites). Paste any LaTeX to make your own card." : "Branding comes from the Graph Builder's Branding menu."}
        </div>
      </aside>

      {exportAll && (
        <div style={{ position: "fixed", left: -10000, top: 0 }} aria-hidden>
          {FIGS.map((f) => <div key={f.id} ref={(el) => { allRef.current[f.id] = el; }}>{render(f)}</div>)}
        </div>
      )}
    </div>
  );
}
