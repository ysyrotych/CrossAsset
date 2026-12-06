"use client";

// Substack figure library: one consistent institutional style, 728px wide (exported at 2× = 1456px, Substack's
// full-width size). Hypothetical figures are computed from the stated assumptions; empirical ones from real data.

import katex from "katex";
import "katex/dist/katex.min.css";
import { createContext, Fragment, useContext, useMemo, type ReactNode } from "react";
import CrossAssetLogo from "@/components/layout/CrossAssetLogo";
import { STYLES } from "@/lib/graphs/styles";
import type { Empirical } from "@/lib/substack/empirical";
import {
  correlatedSample, equalWeightVol, longShortVol, mean, pairs, rng, sameVarDistributions, scenarioVarEs, sharpeSortino, type Report,
} from "@/lib/substack/quant";

export const W = 728;
/** Notes format: the feed shows images ~475px wide, so type is enlarged and plots made taller. */
export const Format = createContext<{ k: number; tall: number }>({ k: 1, tall: 1 });
export const C = {
  navy: "#1f3864", navy2: "#2f4f86", blue: "#3d5f99", sky: "#c8cdd5", gold: "#9aa0a8", teal: "#6d8bb3", burgundy: "#1f3864",
  gray: "#c4c8ce", grid: "#e6e8eb", sub: "#141414", muted: "#6b6f76", axis: "#8a9099", paper: "#ffffff", tint: "#f4f6f9", ink: "#141414",
};
export const FONT = STYLES.crossasset.font;
const SELL = "'Helvetica Neue', Helvetica, Arial, sans-serif";
export interface Brand { show: boolean; tagline: string; showLogo: boolean; author?: string }
export type Params = Record<string, string>;
export interface FigProps { p: Params; title: string; subtitle: string; note: string; num: string; brand: Brand; emp: Empirical | null; image?: string | null; t?: number }

// ── formatting ──────────────────────────────────────────────────────────────
export const pct = (v: number, d = 1) => `${(v * 100).toFixed(d)}%`;
export const usd = (v: number) => `${v < 0 ? "−" : ""}$${Math.round(Math.abs(v)).toLocaleString("en-US")}`;
const sgn = (v: number, d = 1, unit = "%") => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(d)}${unit}`;
const num = (p: Params, k: string, d: number) => { const v = parseFloat((p[k] ?? "").replace("−", "-")); return isFinite(v) ? v : d; };
const list = (p: Params, k: string, d: number[]) => { const v = (p[k] ?? "").split(/[,;\s]+/).map((x) => parseFloat(x.replace("−", "-"))).filter(isFinite); return v.length ? v : d; };
const strs = (p: Params, k: string, d: string[]) => { const v = (p[k] ?? "").split(",").map((x) => x.trim()).filter(Boolean); return v.length ? v : d; };
const date = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const mon = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

// ── KaTeX ───────────────────────────────────────────────────────────────────
export function TeX({ src, display = false, size }: { src: string; display?: boolean; size?: number }) {
  const html = useMemo(() => { try { return katex.renderToString(src, { displayMode: display, throwOnError: false, output: "html" }); } catch { return src; } }, [src, display]);
  return <span style={{ fontSize: size }} dangerouslySetInnerHTML={{ __html: html }} />;
}

// ── frame ───────────────────────────────────────────────────────────────────
export function Frame({ num: n, title, subtitle, note, source, brand, children }: { num: string; title: string; subtitle: string; note?: string; source?: string; brand: Brand; children: ReactNode }) {
  const { k } = useContext(Format);
  const calc = `${brand.author?.trim() || "Yulian Syrotych"} calculations`;
  const src = ((source ?? `Source: CALC (hypothetical inputs).`).replace("CALC", calc).match(/^.*?\.(?=\s|$)/)?.[0]) ?? "";
  void note;
  return (
    <div style={{ width: W, background: C.paper, padding: "24px 32px 16px", fontFamily: SELL, color: C.ink, boxSizing: "border-box" }}>
      <div style={{ fontSize: 18 * k, fontWeight: 700, lineHeight: 1.3, color: C.ink, letterSpacing: "-0.005em" }}>{title}</div>
      {subtitle && <div style={{ fontSize: 12.5 * k, color: C.ink, marginTop: 4, lineHeight: 1.45 }}>{subtitle}</div>}
      <div style={{ marginTop: 16 }}>{children}</div>
      <div style={{ borderTop: `1px solid ${C.gray}`, marginTop: 14, paddingTop: 7, display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 16, fontSize: 10 * k, color: C.ink, lineHeight: 1.5 }}>
        <div style={{ minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{n && <span>Exhibit {n}. </span>}{src}</div>
        {brand.show && (
          <div style={{ display: "flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
            {brand.showLogo && <span style={{ display: "inline-flex", width: 18, height: 18, alignItems: "center", justifyContent: "center", overflow: "visible" }}><span style={{ transform: "scale(0.6)", display: "inline-flex" }}><CrossAssetLogo variant="mark" color="dark" /></span></span>}
            <span style={{ fontWeight: 600, color: C.ink, fontSize: 10.5 * k }}>{brand.tagline}</span>
          </div>
        )}
      </div>
    </div>
  );
}

// ── plot kit ────────────────────────────────────────────────────────────────
export function niceTicks(lo: number, hi: number, n = 5) {
  const step0 = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(step0 || 1));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) ?? step0;
  // Ticks enclose the data (floor/ceil), so a domain built from them never cuts off a value.
  const out: number[] = []; for (let v = Math.floor(lo / step + 1e-9) * step; v <= Math.ceil(hi / step - 1e-9) * step + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}
const lin = (d0: number, d1: number, r0: number, r1: number) => (v: number) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);
type Sc = (v: number) => number;
interface Ax { domain: [number, number]; ticks?: number[]; fmt?: (v: number) => string; label?: string; hide?: boolean; grid?: boolean }
function XY({ w = W - 64, h: h0 = 330, m: m0 = { t: 12, r: 18, b: 42, l: 54 }, x, y, children, zero }: { w?: number; h?: number; m?: { t: number; r: number; b: number; l: number }; x: Ax; y: Ax; children: (sx: Sc, sy: Sc, iw: number, ih: number) => ReactNode; zero?: boolean }) {
  const { k, tall } = useContext(Format);
  const h = Math.round(h0 * tall), m = { ...m0, l: Math.round(m0.l * (k > 1 ? 1.15 : 1)), b: Math.round(m0.b * (k > 1 ? 1.15 : 1)) };
  const iw = w - m.l - m.r, ih = h - m.t - m.b;
  const sx = lin(x.domain[0], x.domain[1], 0, iw), sy = lin(y.domain[0], y.domain[1], ih, 0);
  const inside = (d: [number, number]) => (v: number) => v >= Math.min(...d) - 1e-9 && v <= Math.max(...d) + 1e-9;
  const xt = x.ticks ?? niceTicks(x.domain[0], x.domain[1]).filter(inside(x.domain)), yt = y.ticks ?? niceTicks(y.domain[0], y.domain[1]).filter(inside(y.domain));
  const fx = x.fmt ?? String, fy = y.fmt ?? String;
  return (
    <svg width={w} height={h} style={{ display: "block", fontFamily: SELL, overflow: "visible" }}>
      <g transform={`translate(${m.l},${m.t})`}>
        {y.grid !== false && yt.map((v) => <line key={`gy${v}`} x1={0} x2={iw} y1={sy(v)} y2={sy(v)} stroke={C.grid} />)}
        {x.grid && xt.map((v) => <line key={`gx${v}`} y1={0} y2={ih} x1={sx(v)} x2={sx(v)} stroke={C.grid} />)}
        {zero && y.domain[0] < 0 && y.domain[1] > 0 && <line x1={0} x2={iw} y1={sy(0)} y2={sy(0)} stroke={C.navy} strokeWidth={1} />}
        <line x1={0} x2={iw} y1={ih} y2={ih} stroke={C.axis} />
        {!y.hide && yt.map((v) => <text key={`ty${v}`} x={-8} y={sy(v) + 3.5} textAnchor="end" fontSize={10.5 * k} fill={C.sub}>{fy(v)}</text>)}
        {!x.hide && xt.map((v) => <text key={`tx${v}`} x={sx(v)} y={ih + 16 * k} textAnchor="middle" fontSize={10.5 * k} fill={C.sub}>{fx(v)}</text>)}
        {x.label && <text x={iw / 2} y={ih + 34 * k} textAnchor="middle" fontSize={11 * k} fill={C.sub} fontWeight={600}>{x.label}</text>}
        {y.label && <text transform={`translate(${-42},${ih / 2}) rotate(-90)`} textAnchor="middle" fontSize={11 * k} fill={C.sub} fontWeight={600}>{y.label}</text>}
        {children(sx, sy, iw, ih)}
      </g>
    </svg>
  );
}
const path = (pts: [number, number][]) => pts.map(([a, b], i) => `${i ? "L" : "M"}${a.toFixed(1)},${b.toFixed(1)}`).join("");
function Legend({ items }: { items: { label: string; color: string; dash?: boolean; box?: boolean }[] }) {
  const { k } = useContext(Format);
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 18px", fontSize: 11.5 * k, color: C.ink, marginBottom: 8 }}>
      {items.map((i) => (
        <span key={i.label} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          {i.box ? <span style={{ width: 10, height: 10, background: i.color }} /> : <svg width={18} height={4}><line x1={0} x2={18} y1={2} y2={2} stroke={i.color} strokeWidth={2.4} strokeDasharray={i.dash ? "4 3" : undefined} /></svg>}
          {i.label}
        </span>
      ))}
    </div>
  );
}
function Callout({ children, color = C.navy }: { children: ReactNode; color?: string }) {
  const { k } = useContext(Format);
  void color; void k; void children;
  return null;
}
function NeedsData({ emp }: { emp: Empirical | null }) {
  if (emp) return null;
  return <div style={{ height: 260, display: "grid", placeItems: "center", background: C.tint, color: C.sub, fontSize: 13, borderRadius: 6 }}>Load the historical data (left panel) to compute this figure.</div>;
}

// ── Figure 1: donuts ────────────────────────────────────────────────────────
function arc(cx: number, cy: number, r0: number, r1: number, a0: number, a1: number) {
  const p = (r: number, a: number) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const L = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = p(r1, a0), [x1, y1] = p(r1, a1), [x2, y2] = p(r0, a1), [x3, y3] = p(r0, a0);
  return `M${x0},${y0}A${r1},${r1} 0 ${L} 1 ${x1},${y1}L${x2},${y2}A${r0},${r0} 0 ${L} 0 ${x3},${y3}Z`;
}
const TECH_SHADES = ["#1f3864", "#2f5291", "#4f72a8", "#86a0c3", "#bfcbdb"];
const DONUT_CROSS = ["#1f3864", "#2a8a8c", "#86b4a0", "#8d86bd", "#a7aeb8"];
function Donut({ title, names, subs, colors }: { title: string; names: string[]; subs: string[]; colors: string[] }) {
  const n = names.length, cx = 150, cy = 128, gap = 0.022;
  return (
    <svg width={300} height={262} style={{ fontFamily: SELL, overflow: "visible" }}>
      {names.map((nm, i) => {
        const a0 = (i / n) * 2 * Math.PI + gap, a1 = ((i + 1) / n) * 2 * Math.PI - gap, am = (a0 + a1) / 2;
        const lx = cx + 102 * Math.sin(am), ly = cy - 102 * Math.cos(am), right = Math.sin(am) >= 0;
        return (
          <g key={nm}>
            <path d={arc(cx, cy, 54, 84, a0, a1)} fill={colors[i % colors.length]} />
            <text x={cx + 69 * Math.sin(am)} y={cy - 69 * Math.cos(am) + 4} textAnchor="middle" fontSize={10.5} fontWeight={700} fill={i >= 3 ? C.ink : "#fff"}>{Math.round(100 / n)}%</text>
                        <text x={lx + (right ? 4 : -4)} y={ly - 1} textAnchor={right ? "start" : "end"} fontSize={12} fontWeight={700} fill={C.ink}>{nm}</text>
            {subs[i] && <text x={lx + (right ? 4 : -4)} y={ly + 12} textAnchor={right ? "start" : "end"} fontSize={10} fill={C.sub}>{subs[i]}</text>}
          </g>
        );
      })}
      <text x={cx} y={cy - 6} textAnchor="middle" fontSize={13} fontWeight={700} fill={C.ink}>{title}</text>
      <text x={cx} y={cy + 12} textAnchor="middle" fontSize={10} fill={C.sub}>{n} holdings</text>
      <text x={cx} y={cy + 25} textAnchor="middle" fontSize={10} fill={C.sub}>{Math.round(100 / n)}% each</text>
    </svg>
  );
}
function Fig1({ p, ...f }: FigProps) {
  const tech = strs(p, "tech", ["NVDA", "AMD", "AVGO", "MSFT", "META"]), cross = strs(p, "cross", ["SPY", "VEA", "IWM", "IEF", "GLD"]);
  return (
    <Frame {...f} note={f.note}>
      <div style={{ display: "flex", justifyContent: "space-between", padding: "0 20px" }}>
        <Donut title="Technology" names={tech} subs={strs(p, "techLabels", ["Nvidia", "AMD", "Broadcom", "Microsoft", "Meta"])} colors={TECH_SHADES} />
        <Donut title="Cross-asset" names={cross} subs={strs(p, "crossLabels", ["US equities", "Intl developed", "US small caps", "US Treasuries", "Gold"])} colors={DONUT_CROSS} />
      </div>
      <Callout>Same number of holdings, same 20% weights. The left portfolio has one economic driver; the right has five.</Callout>
    </Frame>
  );
}

// ── Figure 2: correlation scatters ─────────────────────────────────────────
function Fig2({ p, ...f }: FigProps) {
  const rhos = list(p, "rhos", [0.9, 0, -0.9]), n = Math.round(num(p, "n", 150)), seed = Math.round(num(p, "seed", 7));
  const names = strs(p, "labels", ["Strong positive", "No relationship", "Strong negative"]);
  return (
    <Frame {...f} note={f.note || `Illustrative observations (${n} simulated points per panel, seed ${seed}); ρ shown is computed from the plotted points.`}>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        {rhos.map((rho, i) => {
          const { pts, r } = correlatedSample(rho, n, seed + i * 101);
          return (
            <div key={i} style={{ width: 212 }}>
              <div style={{ textAlign: "center", fontSize: 12.5, fontWeight: 700 }}>{names[i] ?? ""}</div>
              <div style={{ textAlign: "center", fontSize: 12, color: C.ink, fontWeight: 600, marginBottom: 2 }}>ρ = {r.toFixed(2)}</div>
              <XY w={212} h={212} m={{ t: 6, r: 6, b: 26, l: 26 }} x={{ domain: [-3.5, 3.5], ticks: [-3, 0, 3], label: "" }} y={{ domain: [-3.5, 3.5], ticks: [-3, 0, 3] }}>
                {(sx, sy) => (
                  <>
                    <line x1={sx(0)} x2={sx(0)} y1={sy(-3.5)} y2={sy(3.5)} stroke={C.grid} />
                    {pts.filter((q) => Math.abs(q.x) < 3.5 && Math.abs(q.y) < 3.5).map((q, k) => <circle key={k} cx={sx(q.x)} cy={sy(q.y)} r={2.6} fill={C.navy} fillOpacity={0.5} />)}
                    <line x1={sx(-3.2)} x2={sx(3.2)} y1={sy(-3.2 * r)} y2={sy(3.2 * r)} stroke={C.blue} strokeWidth={2} />
                  </>
                )}
              </XY>
            </div>
          );
        })}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: C.sub, marginTop: 4, padding: "0 10px" }}>
        <span>Move together</span><span>Move independently</span><span>Move in opposite directions</span>
      </div>
    </Frame>
  );
}

// ── Figure 3: automobile vs carriage illustration ──────────────────────────
function Car({ ink = C.navy, fill = C.tint, paper = "#fff", w = 220, spin = 0, bob = 0, extra }: { ink?: string; fill?: string; paper?: string; w?: number; spin?: number; bob?: number; extra?: ReactNode }) {
  return (
    <svg width={w} height={w * 120 / 220} viewBox="0 0 220 120" fill="none" stroke={ink} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" style={{ overflow: "visible" }}>
      {extra}
      <g transform={`translate(0 ${bob})`}>
      <path d="M22 80 L40 80 L48 62 L150 62 L170 70 L196 72 L198 84 L22 84 Z" fill={fill} />
      <path d="M70 62 L74 30 L132 30 L136 62" fill={paper} /><path d="M66 30 L140 30" strokeWidth={3} />
      <path d="M150 62 L162 44" /><circle cx={163} cy={42} r={5} />
      <path d="M190 66 l10 -2" /><circle cx={203} cy={64} r={4} fill={paper} stroke={ink} />
      {[58, 168].map((cx) => <g key={cx}><circle cx={cx} cy={92} r={18} fill={paper} /><circle cx={cx} cy={92} r={4} />{[0, 45, 90, 135].map((a0) => { const a = a0 + spin; return <line key={a0} x1={cx + 17 * Math.cos(a * Math.PI / 180)} y1={92 + 17 * Math.sin(a * Math.PI / 180)} x2={cx - 17 * Math.cos(a * Math.PI / 180)} y2={92 - 17 * Math.sin(a * Math.PI / 180)} strokeWidth={1.2} />; })}</g>)}
      </g>
      <path d="M6 112 L214 112" stroke={ink} strokeOpacity={0.35} strokeWidth={1.5} />
    </svg>
  );
}
function Carriage({ ink = C.navy, fill = C.tint, paper = "#fff", w = 220, spin = 0, bob = 0 }: { ink?: string; fill?: string; paper?: string; w?: number; spin?: number; bob?: number }) {
  return (
    <svg width={w} height={w * 120 / 220} viewBox="0 0 220 120" fill="none" stroke={ink} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      {/* horse */}
      <g transform={`translate(0 ${bob})`}>
      <path d="M122 62 L170 72" />
      <path d="M149 64 C139 68 136 82 139 96" strokeWidth={3.2} />
      <path d="M150 62 C162 59 174 61 184 57 C190 50 195 41 201 34 L202 27 L206 32 C211 36 215 45 218 51 C219 55 216 57 212 56 C207 54 204 52 202 51 C199 57 197 64 196 71 C195 77 193 81 192 85 L193 108 L188.5 108 L187.5 88 L186 108 L181.5 108 L181 88 C172 90 163 90 157 87 C158 92 159 97 157 101 L157 108 L152.5 108 L152.5 100 C153 96 152 92 150 89 C150 95 149 100 147 103 L147 108 L142.5 108 L142.5 102 C144 96 144 90 143 84 C141 76 143 66 150 62 Z" fill={fill} />
      <path d="M186 58 C191 51 196 43 201 36" strokeWidth={3} />
      <circle cx={207.5} cy={40} r={1.3} fill={ink} stroke="none" />
      <path d="M181 88 L182 98 M187.5 88 L188 98" strokeWidth={1} strokeOpacity={0.5} />
      </g>
      {/* carriage */}
      <path d="M40 40 C40 28 52 22 66 22 L104 22 C116 22 122 30 122 40 L122 72 L40 72 Z" fill={paper} />
      <path d="M58 34 L104 34 L104 56 L58 56 Z" fill={fill} /><path d="M30 22 L130 22" strokeWidth={3} />
      {[[62, 90, 22], [112, 96, 14]].map(([cx, cy, r]) => <g key={cx}><circle cx={cx} cy={cy} r={r} fill={paper} /><circle cx={cx} cy={cy} r={3} />{[0, 30, 60, 90, 120, 150].map((a0) => { const a = a0 + spin * (22 / r); return <line key={a0} x1={cx + (r - 1) * Math.cos(a * Math.PI / 180)} y1={cy + (r - 1) * Math.sin(a * Math.PI / 180)} x2={cx - (r - 1) * Math.cos(a * Math.PI / 180)} y2={cy - (r - 1) * Math.sin(a * Math.PI / 180)} strokeWidth={1.1} />; })}</g>)}
      <path d="M6 112 L214 112" stroke={ink} strokeOpacity={0.35} strokeWidth={1.5} />
    </svg>
  );
}
function Fig3({ p, ...f }: FigProps) {
  const cards: [ReactNode, string, string, string, string][] = [
    [<Car key="c" />, p.carName || "Motor Car Co.", "LONG", "Stock falls ↓", "Lose"],
    [<Carriage key="h" />, p.carriageName || "Carriage Works Ltd.", "SHORT", "Stock rises ↑", "Lose"],
  ];
  return (
    <Frame {...f}>
      <div style={{ display: "flex", gap: 18 }}>
        {cards.map(([art, name, pos, move, res]) => (
          <div key={name} style={{ flex: 1, border: `1px solid ${C.grid}`, padding: "14px 14px 16px", position: "relative" }}>
            <div style={{ display: "grid", placeItems: "center" }}>{art}</div>
            <div style={{ textAlign: "center", fontSize: 14, fontWeight: 700, margin: "6px 0 4px", color: C.ink }}>{name}</div>
            <div style={{ textAlign: "center", fontSize: 12.5, color: C.sub, lineHeight: 1.5 }}><b style={{ color: C.ink }}>{pos === "LONG" ? "Long" : "Short"}.</b> {move.replace(/ [↓↑]$/, "")}, so the position {res.toLowerCase()}es.</div>
          </div>
        ))}
      </div>
      <Callout color={C.burgundy}>{p.punchline || "Scenario: automobile adoption disappoints. Two positions, two industries, one long and one short, and still one underlying bet. The horse is unbothered."}</Callout>
    </Frame>
  );
}

// ── Figure 4: long-short P&L volatility ────────────────────────────────────
function Fig4({ p, ...f }: FigProps) {
  const N = num(p, "notional", 10000), vol = num(p, "vol", 30) / 100, rhos = list(p, "rhos", [0.9, 0, -0.9]);
  const rows = rhos.map((r) => ({ r, v: longShortVol(N, vol, r) }));
  const max = Math.max(...rows.map((x) => x.v)), min = Math.min(...rows.map((x) => x.v));
  const dom = niceTicks(0, max * 1.12, 5);
  return (
    <Frame {...f} subtitle={f.subtitle || `${usd(N)} long, ${usd(N)} short; both stocks ${pct(vol, 0)} annualized volatility; P&L vol = N·σ·√(2 − 2ρ)`}>
      <XY h={60 + rows.length * 56} m={{ t: 4, r: 70, b: 34, l: 150 }} x={{ domain: [0, dom[dom.length - 1]], ticks: dom, fmt: usd, label: "Annualized P&L volatility", grid: true }} y={{ domain: [0, rows.length], ticks: [], grid: false }}>
        {(sx, sy) => rows.map((row, i) => {
          const y = sy(rows.length - i - 0.5);
          return (
            <g key={i}>
              <text x={-14} y={y - 2} textAnchor="end" fontSize={13} fontWeight={700} fill={C.ink}>ρ = {sgn(row.r, 2, "")}</text>
              <text x={-14} y={y + 13} textAnchor="end" fontSize={10.5} fill={C.sub}>{row.r > 0.3 ? "stocks move together" : row.r < -0.3 ? "stocks move opposite" : "unrelated"}</text>
              <rect x={0} y={y - 16} width={sx(row.v)} height={32} rx={2} fill={row.v === max ? C.burgundy : C.navy} fillOpacity={row.v === max ? 1 : 0.35 + 0.65 * (row.v / max)} />
              <text x={sx(row.v) + 8} y={y + 5} fontSize={13.5} fontWeight={700} fill={C.ink}>{usd(row.v)}</text>
            </g>
          );
        })}
      </XY>
      <Callout color={C.burgundy}>Same stocks, same money, same individual volatility. Yet the combined position is <b>{(max / min).toFixed(1)}×</b> more volatile when the stocks are negatively correlated, because the short flips the sign of one return.</Callout>
    </Frame>
  );
}

// Animated Exhibit 3: a short cartoon (GIF export). t runs 0 → 1; the last fifth holds the punchline.
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(x));
const easeOut = (x: number) => 1 - (1 - clamp01(x)) ** 3;
const INK = "#16202e", SKIN = "#f1cfae", HORSE = "#8a6447", HORSE_D = "#5e412d", MANE = "#3a281b";
function Wheel({ cx, cy, r, spin, fill = INK }: { cx: number; cy: number; r: number; spin: number; fill?: string }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill={fill} stroke={INK} strokeWidth={2.5} />
      <circle cx={cx} cy={cy} r={r - 5} fill="#f4f1ea" stroke={INK} strokeWidth={1.5} />
      {[0, 45, 90, 135].map((a0) => { const a = ((a0 + spin) * Math.PI) / 180; return <line key={a0} x1={cx + (r - 5) * Math.cos(a)} y1={cy + (r - 5) * Math.sin(a)} x2={cx - (r - 5) * Math.cos(a)} y2={cy - (r - 5) * Math.sin(a)} stroke={INK} strokeWidth={1.6} />; })}
      <circle cx={cx} cy={cy} r={3.5} fill={INK} />
    </g>
  );
}
function ToonCar({ sec, spin, sooty }: { sec: number; spin: number; sooty: number }) {
  // Hat: launched by the bang, spins once, lands slightly askew with a small bounce.
  const hatT = clamp01((sec - 4.45) / 0.9), land = clamp01((sec - 5.35) / 0.35);
  const hatY = hatT < 1 ? -78 * Math.sin(Math.PI * hatT) : -6 * Math.sin(Math.PI * land) * (1 - land);
  const hatR = hatT > 0 && hatT < 1 ? 360 * ease(hatT) : hatT >= 1 ? -12 : 0;
  const body = sooty > 0 ? "#5b6472" : C.blue, scarf = Math.sin(sec * 9) * 3;
  return (
    <g strokeLinejoin="round" strokeLinecap="round">
      <path d={`M60 -86 C48 ${-90 + scarf} 38 ${-84 - scarf} 24 ${-88 + scarf}`} stroke={C.sky} strokeWidth={5} fill="none" />
      <path d="M40 -60 L40 -88 C40 -95 47 -97 53 -94 L62 -60 Z" fill={C.navy} stroke={INK} strokeWidth={2.5} />
      <rect x={60} y={-86} width={22} height={28} rx={6} fill={C.navy2} stroke={INK} strokeWidth={2.5} />
      <circle cx={74} cy={-97} r={11} fill={sooty > 0 ? "#b9a594" : SKIN} stroke={INK} strokeWidth={2.5} />
      <circle cx={79} cy={-99} r={3.6} fill="#fff" stroke={INK} strokeWidth={1.6} /><circle cx={71} cy={-99} r={3.6} fill="#fff" stroke={INK} strokeWidth={1.6} />
      <path d={sooty > 0 ? "M70 -90 Q75 -93 80 -90" : "M70 -91 Q75 -88 80 -91"} stroke={INK} strokeWidth={1.8} fill="none" />
      {sooty > 0 && <path d="M67 -106 L73 -104 M83 -106 L77 -104" stroke={INK} strokeWidth={2} />}
      <g transform={`translate(0 ${hatY}) rotate(${hatR} 74 -112)`}>
        <rect x={65} y={-125} width={18} height={15} fill={INK} /><rect x={61} y={-111} width={26} height={3.5} rx={1.5} fill={INK} />
      </g>
      <path d="M92 -70 L100 -82" stroke={INK} strokeWidth={2.5} /><ellipse cx={101} cy={-84} rx={6} ry={2.5} fill="none" stroke={INK} strokeWidth={2.2} />
      <path d="M14 -28 C12 -50 24 -60 44 -60 L106 -60 C117 -60 122 -53 128 -49 L170 -45 C178 -44 180 -37 178 -28 Z" fill={body} stroke={INK} strokeWidth={2.5} />
      <path d="M18 -40 L174 -40" stroke="#fff" strokeOpacity={0.35} strokeWidth={2} />
      <path d="M16 -28 C18 -46 62 -46 64 -28 M114 -28 C116 -46 162 -46 164 -28" fill="none" stroke={INK} strokeWidth={2.5} />
      <circle cx={176} cy={-38} r={5.5} fill="#fff" stroke={INK} strokeWidth={2} />
      <path d="M6 -32 L14 -32" stroke={INK} strokeWidth={4} />
      <Wheel cx={40} cy={-21} r={21} spin={spin} /><Wheel cx={140} cy={-21} r={21} spin={spin} />
    </g>
  );
}
function ToonCarriage({ sec, phase, amp, laugh, look, wheel }: { sec: number; phase: number; amp: number; laugh: number; look: number; wheel: number }) {
  const legs = [[14, 0], [26, Math.PI], [60, Math.PI], [72, 0]] as const;
  const bob = -Math.abs(Math.sin(phase)) * 3 * amp, nod = laugh ? Math.sin(sec * 22) * 6 * laugh : 0;
  const tail = Math.sin(sec * 5) * 10, whip = Math.sin(sec * 4) * 8;
  return (
    <g strokeLinejoin="round" strokeLinecap="round">
      <path d="M112 -58 L134 -58" stroke={INK} strokeWidth={3} />
      <path d="M128 -46 L128 -96 C128 -110 140 -116 156 -116 L210 -116 C222 -116 228 -108 228 -96 L228 -46 Z" fill={C.navy} stroke={INK} strokeWidth={2.5} />
      <rect x={150} y={-104} width={40} height={26} rx={3} fill="#cfe0f3" stroke={INK} strokeWidth={2} />
      <path d="M122 -118 L234 -118" stroke={INK} strokeWidth={4} />
      <rect x={112} y={-80} width={18} height={24} rx={5} fill="#5d6b7c" stroke={INK} strokeWidth={2.2} />
      <circle cx={121} cy={-89} r={9} fill={SKIN} stroke={INK} strokeWidth={2.2} />
      <path d="M111 -94 C111 -106 131 -106 131 -94 Z M107 -94 L135 -94" fill={INK} stroke={INK} strokeWidth={2} />
      <path d={`M114 -76 L100 -70 Q ${80 + whip} -96 ${60 + whip} -112`} stroke={INK} strokeWidth={1.6} fill="none" />
      <Wheel cx={142} cy={-17} r={17} spin={wheel * (180 / Math.PI) / 17} fill={C.navy} /><Wheel cx={206} cy={-24} r={24} spin={wheel * (180 / Math.PI) / 24} fill={C.navy} />
      <g transform={`translate(0 ${bob})`}>
        <path d={`M82 -66 C${96 + tail} -58 ${100 + tail} -44 ${94 + tail * 1.4} -30`} stroke={MANE} strokeWidth={7} fill="none" />
        {legs.map(([x, off], i) => { const a = Math.sin(phase + off) * 0.42 * amp; const x2 = x + Math.sin(a) * 40, y2 = -44 + Math.cos(a) * 40; return <g key={i}><path d={`M${x} -48 L${x2} ${y2 - bob}`} stroke={i % 3 ? HORSE_D : HORSE} strokeWidth={8} /><rect x={x2 - 5} y={y2 - bob - 3} width={10} height={5} rx={1.5} fill={INK} /></g>; })}
        <ellipse cx={42} cy={-60} rx={44} ry={19} fill={HORSE} stroke={INK} strokeWidth={2.5} />
        <path d="M30 -72 L112 -60" stroke={INK} strokeWidth={2} strokeOpacity={0.8} />
        <g transform={`rotate(${look * 18 + nod} 6 -76)`}>
          <path d="M12 -74 C4 -88 -4 -98 -12 -106 L-25 -98 C-18 -88 -6 -72 0 -60 Z" fill={HORSE} stroke={INK} strokeWidth={2.5} />
          <path d="M-12 -106 C-2 -96 6 -86 12 -74" stroke={MANE} strokeWidth={6} fill="none" />
          <path d="M-12 -114 C-22 -120 -44 -116 -56 -102 C-60 -95 -54 -90 -45 -92 C-34 -94 -22 -96 -10 -100 Z" fill={HORSE} stroke={INK} strokeWidth={2.5} />
          <path d="M-16 -114 L-12 -128 L-7 -113 Z" fill={HORSE} stroke={INK} strokeWidth={2} />
          {laugh ? <path d="M-33 -108 Q-29 -113 -25 -108" stroke={INK} strokeWidth={2.2} fill="none" /> : <><circle cx={-29} cy={-107} r={3.6} fill="#fff" stroke={INK} strokeWidth={1.5} /><circle cx={-30.5} cy={-107} r={1.8} fill={INK} /></>}
          <circle cx={-51} cy={-99} r={1.6} fill={INK} />
          {laugh ? <><path d="M-55 -94 C-48 -84 -38 -86 -36 -94 Z" fill={INK} /><rect x={-52} y={-94} width={9} height={3} fill="#fff" /></> : <path d="M-54 -93 L-42 -94" stroke={INK} strokeWidth={1.8} />}
        </g>
      </g>
    </g>
  );
}
function Ticker({ x, name, px }: { x: number; name: string; px: number }) {
  const ch = px / 100 - 1;
  return (
    <g transform={`translate(${x} 12)`}>
      <rect width={168} height={52} rx={4} fill="#fff" stroke={C.grid} strokeWidth={1.2} />
      <text x={12} y={20} fontSize={11.5} fontWeight={600} fill={C.ink}>{name}</text>
      <text x={12} y={41} fontSize={17} fontWeight={700} fill={C.ink} style={{ fontVariantNumeric: "tabular-nums" }}>${px.toFixed(2)}</text>
      <text x={156} y={41} textAnchor="end" fontSize={12} fontWeight={700} fill={C.ink} style={{ fontVariantNumeric: "tabular-nums" }}>{Math.abs(ch) < 0.005 ? "0.0%" : `${ch > 0 ? "▲" : "▼"} ${Math.abs(ch * 100).toFixed(1)}%`}</text>
    </g>
  );
}
export const ANIM_SECONDS = 11;
function Fig3Anim({ p, t = 1, ...f }: FigProps) {
  const Wd = W - 64, H = 300, G = 262, sec = t * ANIM_SECONDS;
  const notional = num(p, "notional", 10000);
  const span = (a: number, b: number) => clamp01((sec - a) / (b - a));
  // 0–2 s setup line, 2–3.8 car drives in, 3.8–4.4 coughs, 4.4 bang, 5.0–6.6 carriage trots in, 7.0 "Nah.", 8.2 "Both lose." (held to the end)
  const intro = sec < 2.2 ? 1 - ease(span(1.8, 2.2)) : 0;
  const carX = -210 + 330 * easeOut(span(2.0, 3.8)), drive = sec > 2.0 && sec < 3.7;
  const cough = sec > 3.8 && sec < 4.4, bang = span(4.4, 5.1), sooty = sec > 4.6 ? 1 : 0;
  const shake = cough ? Math.sin(sec * 70) * 2.2 : bang > 0 && bang < 1 ? Math.sin(sec * 90) * 3 * (1 - bang) : 0;
  const carSpin = ((carX + 210) / 21) * (180 / Math.PI);
  const cartIn = span(5.0, 6.6), cartX = 790 - 400 * ease(cartIn);
  const amp = sec < 5.0 ? 0 : cartIn < 1 ? Math.min(1, (1 - cartIn) * 3) : 0;
  const phase = sec * 11, wheel = 400 * ease(cartIn);
  const look = ease(span(6.9, 7.2)), laugh = sec > 7.2 && sec < 8.6 ? Math.min(1, span(7.2, 7.35) * (1 - span(8.45, 8.6))) : 0;
  const bubble = span(7.25, 7.45), bubbleOut = 0, bubbleS = bubble < 1 ? 0.6 + 0.5 * Math.sin(bubble * Math.PI * 0.75) : 1;
  const carPx = 100 - 38 * ease(span(4.5, 5.2)), cartPx = 100 + 38 * ease(span(6.6, 7.4));
  const pnl = notional * (carPx / 100 - 1) - notional * (cartPx / 100 - 1);
  const fin = ease(span(8.2, 8.7));
  const puffs = cough || (sec > 4.6 && sec < 9) ? [0, 1, 2].map((i) => { const a = ((sec * 0.9 + i / 3) % 1); return <circle key={i} cx={carX + 2 - a * 26} cy={G - 34 - a * 26} r={4 + a * 9} fill="#9aa3ae" fillOpacity={0.5 * (1 - a)} />; }) : null;
  const steam = sec > 4.9 ? [0, 1].map((i) => { const a = ((sec * 0.7 + i / 2) % 1); return <path key={i} d={`M${carX + 150 + Math.sin(a * 9) * 4} ${G - 52 - a * 34} q 4 -6 0 -12`} stroke="#c4cbd4" strokeWidth={3} fill="none" strokeOpacity={1 - a} />; }) : null;
  return (
    <Frame {...f}>
      <svg width={Wd} height={H} style={{ display: "block", fontFamily: SELL, overflow: "hidden" }}>
        <rect width={Wd} height={G - 30} fill="#eaf1f8" />
        {[[40, 130, 60, 92], [110, 112, 44, 110], [160, 140, 70, 82], [430, 120, 54, 104], [490, 98, 40, 126], [536, 132, 80, 90], [620, 116, 50, 106]].map(([x, y, w, h], i) => (
          <g key={i}><rect x={x} y={y} width={w} height={h} fill="#d6e1ed" />{Array.from({ length: Math.floor(h / 22) }, (_, r) => <rect key={r} x={x + 8} y={y + 10 + r * 22} width={w - 16} height={7} fill="#e8eff6" />)}</g>
        ))}
        {[[110 + sec * 5, 46], [460 + sec * 4, 64]].map(([x, y], i) => <g key={i} fill="#fff"><ellipse cx={x} cy={y} rx={34} ry={11} /><ellipse cx={x + 18} cy={y - 8} rx={20} ry={11} /></g>)}
        <rect y={G - 30} width={Wd} height={H - G + 30} fill="#d9dee5" />
        <rect y={G - 32} width={Wd} height={4} fill="#c3cad3" />
        {Array.from({ length: 9 }, (_, i) => <rect key={i} x={i * 80 + 10} y={G + 14} width={40} height={4} rx={2} fill="#fff" />)}
        {drive && [0, 1, 2].map((i) => <path key={i} d={`M${carX - 30 - i * 10} ${G - 30 - i * 14} h -${40 + i * 12}`} stroke="#9aa3ae" strokeWidth={2.5} strokeLinecap="round" />)}
        {puffs}
        <g transform={`translate(${carX + shake} ${G})`}><ToonCar sec={sec} spin={carSpin} sooty={sooty} /></g>
        {steam}
        {bang > 0 && bang < 1 && <g transform={`translate(${carX + 95} ${G - 50}) scale(${0.4 + bang * 1.1})`} opacity={1 - bang * 0.9}>
          {[[0, 0, 34], [-30, 10, 24], [30, 8, 26], [-14, -22, 22], [18, -24, 22]].map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill="#aab2bc" stroke={INK} strokeWidth={2} />)}
        </g>}
        <g transform={`translate(${cartX} ${G})`}><ToonCarriage sec={sec} phase={phase} amp={amp} laugh={laugh} look={look} wheel={wheel} /></g>
        {bubble > 0 && bubbleOut < 1 && <g opacity={1 - bubbleOut} transform={`translate(${cartX - 120 + 70} ${G - 150 + 46}) scale(${bubbleS}) translate(-70 -46)`}>
          <rect width={84} height={32} rx={16} fill="#fff" stroke={INK} strokeWidth={2} /><path d="M58 31 L70 46 L66 31 Z" fill="#fff" stroke={INK} strokeWidth={2} /><rect x={59} y={28} width={8} height={5} fill="#fff" />
          <text x={42} y={21} textAnchor="middle" fontSize={14} fontWeight={700} fill={INK}>Nah.</text>
        </g>}
        <Ticker x={12} name={p.carName || "Motor Car Co."} px={carPx} />
        <Ticker x={Wd - 180} name={p.carriageName || "Carriage Works Ltd."} px={cartPx} />
        {intro > 0 && <g opacity={intro} transform={`translate(${Wd / 2} ${150 - (1 - intro) * 10})`}>
          <rect x={-170} y={-30} width={340} height={60} rx={4} fill="#fff" stroke={INK} strokeWidth={1.5} />
          <text x={0} y={-5} textAnchor="middle" fontSize={17} fontWeight={700} fill={INK}>Long the car. Short the horse.</text>
          <text x={0} y={16} textAnchor="middle" fontSize={12} fill={INK}>1908: two positions, {usd(notional)} each side</text>
        </g>}
        {fin > 0 && <g opacity={fin} transform={`translate(${Wd / 2} ${90 + (1 - fin) * 10})`}>
          <rect x={-150} y={-24} width={300} height={48} rx={4} fill="#fff" stroke={INK} strokeWidth={1.5} />
          <text x={0} y={-3} textAnchor="middle" fontSize={15} fontWeight={700} fill={INK}>Both lose.</text>
          <text x={0} y={15} textAnchor="middle" fontSize={11.5} fill={INK} style={{ fontVariantNumeric: "tabular-nums" }}>Combined P&amp;L on {usd(notional)} each side: {pnl < 0 ? "−" : "+"}${Math.abs(Math.round(pnl)).toLocaleString("en-US")}</text>
        </g>}
      </svg>
    </Frame>
  );
}

// ── Figure 5: correlation matrices ─────────────────────────────────────────
function divColor(v: number) {
  const t = Math.max(-1, Math.min(1, v));
  return rgbStr(divRgb(t));
}
// Standard red–white–blue diverging scale (ColorBrewer RdBu): red negative, white zero, blue positive.
const POS_STOPS: [number, number[]][] = [[0, [247, 247, 247]], [0.2, [209, 229, 240]], [0.4, [146, 197, 222]], [0.6, [67, 147, 195]], [0.8, [33, 102, 172]], [1, [5, 48, 97]]];
const NEG_STOPS: [number, number[]][] = [[0, [247, 247, 247]], [0.2, [253, 219, 199]], [0.4, [244, 165, 130]], [0.6, [214, 96, 77]], [0.8, [178, 24, 43]], [1, [103, 0, 31]]];
const rgbStr = (c: number[]) => `rgb(${c.map(Math.round).join(",")})`;
function divRgb(t: number): number[] {
  const stops = t < 0 ? NEG_STOPS : POS_STOPS, x = Math.min(1, Math.abs(t));
  for (let i = 1; i < stops.length; i++) { const [t1, c1] = stops[i], [t0, c0] = stops[i - 1]; if (x <= t1) { const k = (x - t0) / (t1 - t0); return c0.map((v, j) => v + (c1[j] - v) * k); } }
  return stops[stops.length - 1][1];
}
const darkCell = (v: number) => { const [r, g, b] = divRgb(v); return 0.299 * r + 0.587 * g + 0.114 * b < 150;
}
function Matrix({ m, names, title, avg }: { m: number[][]; names: string[]; title: string; avg: number }) {
  const cs = 50, lw = 46;
  return (
    <div>
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6, marginLeft: lw }}>{title}</div>
      <svg width={lw + cs * names.length} height={22 + cs * names.length} style={{ fontFamily: SELL }}>
        {names.map((n, j) => <text key={`c${n}`} x={lw + j * cs + cs / 2} y={14} textAnchor="middle" fontSize={10.5} fontWeight={700} fill={C.ink}>{n}</text>)}
        {m.map((row, i) => (
          <g key={i}>
            <text x={lw - 6} y={22 + i * cs + cs / 2 + 4} textAnchor="end" fontSize={10.5} fontWeight={700} fill={C.ink}>{names[i]}</text>
            {row.map((v, j) => (
              <g key={j}>
                <rect x={lw + j * cs + 1} y={22 + i * cs + 1} width={cs - 2} height={cs - 2} fill={divColor(v)} />
                <text x={lw + j * cs + cs / 2} y={22 + i * cs + cs / 2 + 4} textAnchor="middle" fontSize={11.5} fontWeight={i === j ? 400 : 600} fill={darkCell(v) ? "#fff" : C.ink}>{v.toFixed(2)}</text>
              </g>
            ))}
          </g>
        ))}
      </svg>
      <div style={{ fontSize: 11.5, color: C.sub, marginLeft: lw, marginTop: 4 }}>Average pairwise ρ = <b style={{ color: C.ink }}>{avg.toFixed(2)}</b></div>
    </div>
  );
}
function ScaleBar() {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 10.5, color: C.sub, justifyContent: "center", marginTop: 10 }}>
      <span>−1</span><div style={{ width: 220, height: 9, background: `linear-gradient(90deg, ${[-1, -0.6, -0.3, 0, 0.3, 0.6, 1].map(divColor).join(", ")})`, border: `1px solid ${C.grid}` }} /><span>+1</span>
      <span style={{ marginLeft: 8 }}>Correlation of daily returns</span>
    </div>
  );
}
function Fig5({ p, emp, ...f }: FigProps) {
  const tech = strs(p, "tech", ["NVDA", "AMD", "AVGO", "MSFT", "META"]), cross = strs(p, "cross", ["SPY", "VEA", "IWM", "IEF", "GLD"]);
  return (
    <Frame {...f} subtitle={f.subtitle || (emp ? `Pearson correlation of daily total returns, ${date(emp.from)} to ${date(emp.to)} (${emp.nDays.toLocaleString("en-US")} common trading days)` : "")}
      source={emp ? "Source: Yahoo Finance adjusted closes (dividends reinvested); CALC." : undefined}>
      <NeedsData emp={emp} />
      {emp && <><div style={{ display: "flex", justifyContent: "space-around" }}>
        <Matrix m={emp.techCorr} names={tech} title="Technology portfolio" avg={emp.techAvg} />
        <Matrix m={emp.crossCorr} names={cross} title="Cross-asset portfolio" avg={emp.crossAvg} />
      </div><ScaleBar /></>}
    </Frame>
  );
}

// ── Figure 6: vol vs correlation ───────────────────────────────────────────
const RAMP = ["#bfcbdb", "#86a0c3", "#3d5f99", "#1f3864"];
function Fig6({ p, ...f }: FigProps) {
  const vol = num(p, "vol", 30) / 100, ns = list(p, "ns", [5, 10, 20, 50]);
  const rs = Array.from({ length: 101 }, (_, i) => i / 100);
  return (
    <Frame {...f} subtitle={f.subtitle || `Individual asset volatility ${pct(vol, 0)}, equal weights, σₚ = σ·√((1 + (n − 1)ρ) / n)`}>
      <Legend items={ns.map((n, i) => ({ label: `${n} holdings`, color: RAMP[i % RAMP.length] }))} />
      <XY x={{ domain: [0, 1], ticks: [0, 0.25, 0.5, 0.75, 1], fmt: (v) => v.toFixed(2), label: "Average pairwise correlation (ρ)" }} y={{ domain: [0, vol * 1.1], fmt: (v) => pct(v, 0), label: "Portfolio volatility" }}>
        {(sx, sy) => (
          <>
            {ns.map((n, i) => <path key={n} d={path(rs.map((r) => [sx(r), sy(equalWeightVol(n, vol, r))]))} stroke={RAMP[i % RAMP.length]} strokeWidth={2.4} fill="none" />)}
            {ns.map((n) => <text key={`l${n}`} x={sx(0) + 8} y={sy(equalWeightVol(n, vol, 0)) + 4} fontSize={10.5} fontWeight={700} fill={C.ink} stroke="#fff" strokeWidth={3.5} paintOrder="stroke">n={n}: {pct(equalWeightVol(n, vol, 0))}</text>)}
            <line x1={sx(0)} x2={sx(1)} y1={sy(vol)} y2={sy(vol)} stroke={C.burgundy} strokeDasharray="4 3" />
            <circle cx={sx(1)} cy={sy(vol)} r={5} fill={C.burgundy} />
            <text x={sx(1) - 8} y={sy(vol) - 10} textAnchor="end" fontSize={11.5} fontWeight={700} fill={C.ink}>All curves converge at {pct(vol, 0)}: no diversification when ρ = 1</text>
          </>
        )}
      </XY>
    </Frame>
  );
}

// ── Figure 7: vol vs number of holdings ────────────────────────────────────
function Fig7({ p, ...f }: FigProps) {
  const vol = num(p, "vol", 30) / 100, rhos = list(p, "rhos", [0, 0.25, 0.5, 0.75]), maxN = Math.round(num(p, "maxN", 50));
  const ns = Array.from({ length: maxN }, (_, i) => i + 1);
  return (
    <Frame {...f} subtitle={f.subtitle || `Equal-weight portfolio of assets with ${pct(vol, 0)} volatility each; dashed lines show the floor σ√ρ that no number of holdings can break`}>
      <Legend items={rhos.map((r, i) => ({ label: `ρ = ${r.toFixed(2)}`, color: RAMP[(rhos.length - 1 - i) % RAMP.length] }))} />
      <XY m={{ t: 12, r: 120, b: 42, l: 54 }} x={{ domain: [1, maxN], ticks: niceTicks(0, maxN).filter((v) => v >= 1 || v === 0).map((v) => Math.max(1, v)), fmt: String, label: "Number of holdings" }} y={{ domain: [0, vol * 1.05], fmt: (v) => pct(v, 0), label: "Portfolio volatility" }}>
        {(sx, sy) => rhos.map((r, i) => {
          const c = RAMP[(rhos.length - 1 - i) % RAMP.length], floor = vol * Math.sqrt(r), end = equalWeightVol(maxN, vol, r);
          return (
            <g key={r}>
              {r > 0 && <line x1={sx(1)} x2={sx(maxN)} y1={sy(floor)} y2={sy(floor)} stroke={c} strokeDasharray="4 4" strokeWidth={1.2} />}
              <path d={path(ns.map((n) => [sx(n), sy(equalWeightVol(n, vol, r))]))} stroke={c} strokeWidth={2.4} fill="none" />
              <text x={sx(maxN) + 8} y={sy(end) + 4} fontSize={11} fontWeight={700} fill={C.ink}>ρ={r.toFixed(2)}: {pct(end)}</text>
              {r > 0 && <text x={sx(maxN) + 8} y={sy(end) + 17} fontSize={9.5} fill={C.sub}>floor {pct(floor)}</text>}
            </g>
          );
        })}
      </XY>
      <Callout>Going from 1 to 10 holdings does most of the work. After that, what you add matters far more than how many: at ρ = 0.50 even infinitely many stocks leave {pct(vol * Math.sqrt(0.5))} volatility.</Callout>
    </Frame>
  );
}

// ── Figure 8: beta regression ──────────────────────────────────────────────
function Fig8({ p, emp, ...f }: FigProps) {
  const stock = p.stock || "NVDA", bench = p.bench || "SPY";
  if (!emp) return <Frame {...f}><NeedsData emp={emp} /></Frame>;
  const { x, y, alpha, beta, r2, n } = emp.beta;
  const lim = Math.max(...x.map(Math.abs)), limY = Math.max(...y.map(Math.abs));
  const dx = niceTicks(-lim, lim, 6), dy = niceTicks(-limY, limY, 6);
  const xd: [number, number] = [dx[0], dx[dx.length - 1]], yd: [number, number] = [dy[0], dy[dy.length - 1]];
  return (
    <Frame {...f} subtitle={f.subtitle || `Daily total returns, ${date(emp.from)} to ${date(emp.to)}; ordinary least squares fit`} source="Source: Yahoo Finance adjusted closes; CALC.">
      <div style={{ position: "relative" }}>
        <XY h={380} x={{ domain: xd, ticks: dx, fmt: (v) => pct(v, 0), label: `${bench} daily return`, grid: true }} y={{ domain: yd, ticks: dy, fmt: (v) => pct(v, 0), label: `${stock} daily return` }}>
          {(sx, sy) => (
            <>
              <line x1={sx(0)} x2={sx(0)} y1={sy(yd[0])} y2={sy(yd[1])} stroke={C.axis} strokeWidth={0.8} />
              <line x1={sx(xd[0])} x2={sx(xd[1])} y1={sy(0)} y2={sy(0)} stroke={C.axis} strokeWidth={0.8} />
              {x.map((v, i) => <circle key={i} cx={sx(v)} cy={sy(y[i])} r={2} fill={C.navy} fillOpacity={0.28} />)}
              <line x1={sx(xd[0])} x2={sx(xd[1])} y1={sy(alpha + beta * xd[0])} y2={sy(alpha + beta * xd[1])} stroke={C.burgundy} strokeWidth={2.4} />
            </>
          )}
        </XY>
        <div style={{ position: "absolute", left: 74, top: 18, background: "rgba(255,255,255,0.94)", border: `1px solid ${C.grid}`, borderRadius: 6, padding: "10px 14px", fontSize: 12.5, lineHeight: 1.7 }}>
          <div style={{ fontWeight: 700, color: C.ink }}><TeX src={`R_{\\text{${stock}}} = ${(alpha * 100).toFixed(2)}\\% + ${beta.toFixed(2)}\\,R_{\\text{${bench}}}`} /></div>
          <div>Beta <b>{beta.toFixed(2)}</b>, R² <b>{r2.toFixed(2)}</b>, n = <b>{n.toLocaleString("en-US")}</b> days</div>
        </div>
      </div>
    </Frame>
  );
}

// ── Figure 9: beta-implied moves ───────────────────────────────────────────
function Fig9({ p, ...f }: FigProps) {
  const ws = list(p, "weights", [50, 30, 15, 5]), bs = list(p, "betas", [2.8, 1.6, 1.1, 0.7]);
  const beta = ws.reduce((s, w, i) => s + (w / 100) * (bs[i] ?? 0), 0);
  const up = num(p, "mktUp", 12), dn = num(p, "mktDown", -7.5), port = num(p, "portfolio", 35);
  const groups = [{ k: `Market rally (S&P ${sgn(up)})`, a: port, b: beta * up }, { k: `Market decline (S&P ${sgn(dn)})`, a: -port, b: beta * dn }];
  const lim = Math.max(...groups.flatMap((g) => [Math.abs(g.a), Math.abs(g.b)])) * 1.3, t = niceTicks(-lim, lim, 6);
  return (
    <Frame {...f} subtitle={f.subtitle || `Hypothetical portfolio with weighted beta ${beta.toFixed(2)}; beta-implied move = β × market return`} note={f.note || "Simplified sensitivity calculation, not formal performance attribution."}>
      <Legend items={[{ label: "Portfolio return", color: C.navy, box: true }, { label: `Beta-implied market-related move (β = ${beta.toFixed(2)})`, color: C.sky, box: true }]} />
      <XY h={300} x={{ domain: [0, 2], ticks: [], grid: false }} y={{ domain: [t[0], t[t.length - 1]], ticks: t, fmt: (v) => `${v}%` }} zero>
        {(sx, sy) => groups.map((g, i) => {
          const cx = sx(i + 0.5);
          return (
            <g key={g.k}>
              {[[g.a, C.navy, -44], [g.b, C.sky, 4]].map(([v, c, off]) => (
                <g key={String(c)}>
                  <rect x={cx + (off as number)} y={Math.min(sy(0), sy(v as number))} width={40} height={Math.abs(sy(v as number) - sy(0))} fill={c as string} />
                  <text x={cx + (off as number) + 20} y={(v as number) >= 0 ? sy(v as number) - 6 : sy(v as number) + 15} textAnchor="middle" fontSize={12.5} fontWeight={700} fill={C.ink}>{sgn(v as number)}</text>
                </g>
              ))}
              <text x={cx} y={sy(t[0]) + 18} textAnchor="middle" fontSize={11.5} fontWeight={600} fill={C.ink}>{g.k}</text>
            </g>
          );
        })}
      </XY>
    </Frame>
  );
}

// ── Figure 10: equal capital, unequal risk ─────────────────────────────────
export function riskSplit(p: Params) {
  const vA = num(p, "volA", 60) / 100, vB = num(p, "volB", 15) / 100, wA = num(p, "weightA", 50) / 100, rho = num(p, "rho", 0);
  const wB = 1 - wA, a = wA * wA * vA * vA + wA * wB * rho * vA * vB, b = wB * wB * vB * vB + wA * wB * rho * vA * vB;
  return { vA, vB, wA, wB, rho, rcA: a / (a + b), rcB: b / (a + b) };
}
export function SplitBars({ p, big = false }: { p: Params; big?: boolean }) {
  const s = riskSplit(p);
  const row = (label: string, a: number, b: number) => (
    <div style={{ marginBottom: big ? 22 : 16 }}>
      <div style={{ fontSize: big ? 14 : 12.5, fontWeight: 700, marginBottom: 6, color: C.ink }}>{label}</div>
      <div style={{ display: "flex", height: big ? 64 : 48, overflow: "hidden" }}>
        <div style={{ width: `${a * 100}%`, background: C.navy, color: "#fff", display: "flex", alignItems: "center", paddingLeft: 14, fontSize: big ? 20 : 16, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{Math.round(a * 100)}%</div>
        <div style={{ width: `${b * 100}%`, background: C.sky, color: C.ink, display: "flex", alignItems: "center", justifyContent: b < 0.12 ? "center" : "flex-start", paddingLeft: b < 0.12 ? 0 : 14, fontSize: big ? 20 : 16, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{Math.round(b * 100)}%</div>
      </div>
    </div>
  );
  return (
    <div>
      <Legend items={[{ label: `Asset A, ${pct(s.vA, 0)} volatility`, color: C.navy, box: true }, { label: `Asset B, ${pct(s.vB, 0)} volatility`, color: C.sky, box: true }]} />
      {row("Share of capital", s.wA, s.wB)}
      {row("Share of portfolio risk (variance)", s.rcA, s.rcB)}
    </div>
  );
}
function Fig10({ p, ...f }: FigProps) {
  const s = riskSplit(p);
  return (
    <Frame {...f} subtitle={f.subtitle || `Two ${s.wA === 0.5 ? "equally weighted" : ""} assets, correlation ${s.rho.toFixed(2)}; risk share = wᵢ(Σw)ᵢ / wᵀΣw`}>
      <SplitBars p={p} />
      <Callout>Half the money, <b>{Math.round(s.rcA * 100)}%</b> of the risk. A brokerage pie chart shows the top bar; your P&L lives in the bottom one.</Callout>
    </Frame>
  );
}

// ── Figure 11: capital vs risk contributions (empirical) ───────────────────
function RCBars({ names, rc, title, vol }: { names: string[]; rc: number[]; title: string; vol: number }) {
  const w = 1 / names.length, lo = Math.min(0, ...rc) * 1.15, hi = Math.max(w, ...rc) * 1.18, t = niceTicks(lo, hi, 5);
  return (
    <div>
      <div style={{ fontSize: 13, fontWeight: 700 }}>{title}</div>
      <div style={{ fontSize: 11, color: C.sub, marginBottom: 2 }}>Portfolio volatility {pct(vol)}</div>
      <XY w={322} h={250} m={{ t: 16, r: 6, b: 26, l: 40 }} x={{ domain: [0, names.length], ticks: [], grid: false }} y={{ domain: [t[0], t[t.length - 1]], ticks: t, fmt: (v) => pct(v, 0) }} zero>
        {(sx, sy) => names.map((n, i) => {
          const cx = sx(i + 0.5);
          return (
            <g key={n}>
              <rect x={cx - 23} y={sy(w)} width={21} height={sy(0) - sy(w)} fill={C.gray} />
              <rect x={cx + 1} y={Math.min(sy(0), sy(rc[i]))} width={21} height={Math.abs(sy(rc[i]) - sy(0))} fill={C.navy} />
              <text x={cx + 11.5} y={rc[i] >= 0 ? sy(rc[i]) - 4 : sy(rc[i]) + 11} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={C.ink}>{Math.round(rc[i] * 100)}%</text>
              <text x={cx} y={sy(t[0]) + 16} textAnchor="middle" fontSize={10.5} fontWeight={700} fill={C.ink}>{n}</text>
            </g>
          );
        })}
      </XY>
    </div>
  );
}
function Fig11({ p, emp, ...f }: FigProps) {
  const tech = strs(p, "tech", ["NVDA", "AMD", "AVGO", "MSFT", "META"]), cross = strs(p, "cross", ["SPY", "VEA", "IWM", "IEF", "GLD"]);
  return (
    <Frame {...f} subtitle={f.subtitle || (emp ? `Equal 20% capital weights; contribution to variance from the daily covariance matrix, ${date(emp.from)} to ${date(emp.to)}` : "")} source={emp ? "Source: Yahoo Finance adjusted closes; CALC. Negative values reduce portfolio variance." : undefined}>
      <NeedsData emp={emp} />
      {emp && <><Legend items={[{ label: "Capital weight", color: C.gray, box: true }, { label: "Contribution to portfolio variance", color: C.navy, box: true }]} />
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <RCBars names={tech} rc={emp.techRC} title="Technology portfolio" vol={emp.techVol} />
          <RCBars names={cross} rc={emp.crossRC} title="Cross-asset portfolio" vol={emp.crossVol} />
        </div></>}
    </Frame>
  );
}

// ── Figure 12: Sharpe lines ────────────────────────────────────────────────
function Fig12({ p, ...f }: FigProps) {
  const rf = num(p, "rf", 4), A = { r: num(p, "retA", 35), v: num(p, "volA", 65) }, B = { r: num(p, "retB", 12), v: num(p, "volB", 15) };
  const sA = (A.r - rf) / A.v, sB = (B.r - rf) / B.v, xm = Math.max(A.v, B.v) * 1.12, ym = Math.max(A.r, B.r, rf + sB * xm) * 1.12;
  return (
    <Frame {...f} subtitle={f.subtitle || `Hypothetical portfolios; Sharpe ratio = (return − ${rf}% risk-free) / volatility = slope of the line from the risk-free rate`}>
      <XY h={340} x={{ domain: [0, xm], fmt: (v) => `${v}%`, label: "Annualized volatility" }} y={{ domain: [0, ym], fmt: (v) => `${v}%`, label: "Average annual return" }}>
        {(sx, sy) => (
          <>
            {[[A, sA, C.navy, "Portfolio A"], [B, sB, C.blue, "Portfolio B"]].map(([pt, s, c, nm]) => {
              const q = pt as { r: number; v: number };
              return (
                <g key={nm as string}>
                  <line x1={sx(0)} y1={sy(rf)} x2={sx(xm)} y2={sy(rf + (s as number) * xm)} stroke={c as string} strokeWidth={1.6} strokeDasharray="5 4" />
                  <circle cx={sx(q.v)} cy={sy(q.r)} r={7} fill={c as string} />
                  <text x={sx(q.v) + (nm === "Portfolio A" ? -12 : 12)} y={sy(q.r) + (nm === "Portfolio A" ? -12 : 22)} textAnchor={nm === "Portfolio A" ? "end" : "start"} fontSize={12.5} fontWeight={700} fill={C.ink}>{nm as string}: {q.r}% return, {q.v}% vol</text>
                  <text x={sx(q.v) + (nm === "Portfolio A" ? -12 : 12)} y={sy(q.r) + (nm === "Portfolio A" ? 4 : 38)} textAnchor={nm === "Portfolio A" ? "end" : "start"} fontSize={12} fill={C.ink}>Sharpe {(s as number).toFixed(2)}</text>
                </g>
              );
            })}
            <circle cx={sx(0)} cy={sy(rf)} r={5} fill={C.gold} />
            <text x={sx(0) + 10} y={sy(rf) + 16} fontSize={11.5} fontWeight={700} fill={C.ink}>Risk-free {rf}%</text>
          </>
        )}
      </XY>
      <Callout>Portfolio A earns {(A.r / B.r).toFixed(1)}× the return, but Portfolio B earns more excess return per unit of volatility ({sB.toFixed(2)} vs {sA.toFixed(2)}). The steeper line wins.</Callout>
    </Frame>
  );
}

// ── Figure 13: Sharpe vs Sortino ───────────────────────────────────────────
function Fig13({ p, ...f }: FigProps) {
  const r = list(p, "returns", [8, 6, 5, 4, -10]), target = num(p, "target", 0);
  const s = sharpeSortino(r.map((x) => x / 100), target / 100), m = s.mean * 100;
  const lo = Math.min(...r, target) - 2, hi = Math.max(...r) + 2, t = niceTicks(lo, hi, 5);
  const panel = (mode: "sharpe" | "sortino") => (
    <div style={{ width: 322 }}>
      <div style={{ fontSize: 13, fontWeight: 700 }}>{mode === "sharpe" ? "Total volatility: every deviation from the mean" : `Downside deviation: only shortfall below ${target}%`}</div>
      <XY w={322} h={240} m={{ t: 14, r: 8, b: 26, l: 40 }} x={{ domain: [0, r.length], ticks: [], grid: false }} y={{ domain: [t[0], t[t.length - 1]], ticks: t, fmt: (v) => `${v}%` }} zero>
        {(sx, sy) => (
          <>
            {r.map((v, i) => {
              const cx = sx(i + 0.5), neg = v < target, faded = mode === "sortino" && !neg;
              return (
                <g key={i}>
                  <rect x={cx - 18} y={Math.min(sy(0), sy(v))} width={36} height={Math.abs(sy(v) - sy(0))} fill={v < 0 ? "#9a9a9a" : C.teal} fillOpacity={faded ? 0.25 : 1} />
                  {mode === "sharpe" && <line x1={cx + 24} x2={cx + 24} y1={sy(m)} y2={sy(v)} stroke={C.gold} strokeWidth={2.4} />}
                  {mode === "sortino" && neg && <line x1={cx + 24} x2={cx + 24} y1={sy(target)} y2={sy(v)} stroke={C.gold} strokeWidth={2.4} />}
                  <text x={cx} y={v >= 0 ? sy(v) - 5 : sy(v) + 13} textAnchor="middle" fontSize={11} fontWeight={700} fill={C.ink}>{sgn(v, 0)}</text>
                  <text x={cx} y={sy(t[0]) + 16} textAnchor="middle" fontSize={10.5} fill={C.sub}>M{i + 1}</text>
                </g>
              );
            })}
            {mode === "sharpe" ? <><line x1={0} x2={sx(r.length)} y1={sy(m)} y2={sy(m)} stroke={C.gold} strokeDasharray="4 3" /><text x={sx(r.length)} y={sy(m) - 4} textAnchor="end" fontSize={10} fill={C.ink} fontWeight={700}>mean {m.toFixed(1)}%</text></>
              : <text x={sx(r.length)} y={sy(target) - 4} textAnchor="end" fontSize={10} fill={C.ink} fontWeight={700}>target {target}%</text>}
          </>
        )}
      </XY>
      <div style={{ fontSize: 12.5, marginTop: 4 }}>{mode === "sharpe" ? <>Monthly Sharpe = {m.toFixed(1)}% / {(s.sd * 100).toFixed(2)}% = <b>{s.sharpe.toFixed(2)}</b></> : <>Monthly Sortino = {m.toFixed(1)}% / {(s.dd * 100).toFixed(2)}% = <b>{s.sortino.toFixed(2)}</b></>}</div>
    </div>
  );
  return (
    <Frame {...f} subtitle={f.subtitle || `Hypothetical monthly returns ${r.map((x) => sgn(x, 0)).join(", ")}; population standard deviation; ${target}% target`}>
      <div style={{ display: "flex", justifyContent: "space-between" }}>{panel("sharpe")}{panel("sortino")}</div>
      <Callout>Gold lines are what each ratio counts as risk. The four good months inflate total volatility, but not downside deviation.</Callout>
    </Frame>
  );
}

// ── Figure 14: scenario VaR / ES ───────────────────────────────────────────
const DEFAULT_SCEN = [-9250, -7000, -5500, -4100, -3200, -2500, -1800, -1200, -600, -200, 300, 800, 1300, 1700, 2200, 2700, 3300, 3900, 4600, 5400];
function Fig14({ p, ...f }: FigProps) {
  const pnl = list(p, "scenarios", DEFAULT_SCEN).sort((a, b) => a - b), c = num(p, "confidence", 90) / 100;
  const r = scenarioVarEs(pnl, c);
  const lo = Math.min(...pnl) * 1.12, hi = Math.max(...pnl) * 1.15, t = niceTicks(lo, hi, 6);
  return (
    <Frame {...f} subtitle={f.subtitle || `${pnl.length} equally weighted one-day scenarios for a $100,000 portfolio, sorted worst to best; ${Math.round(c * 100)}% confidence`}
      note={f.note || `Scenarios are hypothetical, defined for illustration. VaR convention: the loss exceeded only by the worst ${r.k} scenarios.`}>
      <XY h={320} m={{ t: 12, r: 150, b: 30, l: 62 }} x={{ domain: [0, pnl.length], ticks: [], grid: false }} y={{ domain: [t[0], t[t.length - 1]], ticks: t, fmt: usd }} zero>
        {(sx, sy, iw) => (
          <>
            {pnl.map((v, i) => <rect key={i} x={sx(i) + 3} width={sx(1) - sx(0) - 6} y={Math.min(sy(0), sy(v))} height={Math.abs(sy(v) - sy(0))} fill={i < r.k ? C.navy : v < 0 ? "#9a9a9a" : "#c4d3e8"} />)}
            {[[r.var, C.navy, `${Math.round(c * 100)}% VaR: ${usd(r.var)}`, "6 4"], [r.es, C.blue, `Expected Shortfall: ${usd(r.es)}`, "2 3"]].map(([v, col, lab, d]) => (
              <g key={lab as string}>
                <line x1={0} x2={iw + 6} y1={sy(-(v as number))} y2={sy(-(v as number))} stroke={col as string} strokeWidth={1.6} strokeDasharray={d as string} />
                <text x={iw + 10} y={sy(-(v as number)) + 4} fontSize={11.5} fontWeight={700} fill={C.ink}>{lab as string}</text>
              </g>
            ))}
            <text x={sx(r.k) + 4} y={sy(t[t.length - 1]) + 10} fontSize={10.5} fill={C.sub}>← worst {Math.round((1 - c) * 100)}%</text>
          </>
        )}
      </XY>
      <Callout color={C.burgundy}>VaR tells you where the bad tail <i>starts</i> ({usd(r.var)}). Expected Shortfall tells you what it <i>costs</i> on average: ({r.tail.map((x) => usd(x)).join(" + ")}) / {r.k} = <b>{usd(r.es)}</b>.</Callout>
    </Frame>
  );
}

// ── Figure 15: same VaR, different ES ──────────────────────────────────────
function Fig15({ p, ...f }: FigProps) {
  const V = num(p, "var", 3000), d = sameVarDistributions(V);
  const xs = Array.from({ length: 401 }, (_, i) => -2 * V + (i / 400) * 6 * V);
  const ymax = Math.max(d.normal.pdf(0), d.fat.pdf(0)) * 1.12;
  const area = (pdf: (x: number) => number, sx: Sc, sy: Sc) => path([[sx(V), sy(0)], ...xs.filter((x) => x >= V).map((x) => [sx(x), sy(pdf(x))] as [number, number]), [sx(xs[xs.length - 1]), sy(0)]]) + "Z";
  return (
    <Frame {...f} subtitle={f.subtitle || `Two hypothetical one-day loss distributions with the same 95% VaR (${usd(V)}): normal vs fat-tailed (Student-t, 3 d.f.), both properly normalized`}
      note={f.note || "Expected Shortfall in closed form: normal σ·φ(z)/α; Student-t s·((ν + t²)/(ν − 1))·f(t)/α, α = 5%."}>
      <Legend items={[{ label: `Normal, ES ${usd(d.normal.es)}`, color: C.teal }, { label: `Fat-tailed, ES ${usd(d.fat.es)}`, color: C.navy }]} />
      <XY h={320} x={{ domain: [xs[0], xs[xs.length - 1]], fmt: usd, label: "One-day loss" }} y={{ domain: [0, ymax], ticks: [], hide: true, label: "Probability" }}>
        {(sx, sy) => (
          <>
            <path d={area(d.normal.pdf, sx, sy)} fill={C.blue} fillOpacity={0.18} />
            <path d={area(d.fat.pdf, sx, sy)} fill={C.navy} fillOpacity={0.12} />
            <path d={path(xs.map((x) => [sx(x), sy(d.normal.pdf(x))]))} stroke={C.blue} strokeWidth={2.2} fill="none" />
            <path d={path(xs.map((x) => [sx(x), sy(d.fat.pdf(x))]))} stroke={C.navy} strokeWidth={2.2} fill="none" />
            <line x1={sx(V)} x2={sx(V)} y1={sy(0)} y2={sy(ymax * 0.92)} stroke={C.navy} strokeWidth={1.6} />
            <text x={sx(V) + 6} y={sy(ymax * 0.9)} fontSize={11.5} fontWeight={700} fill={C.ink}>95% VaR {usd(V)}, identical for both</text>
            {[[d.normal.es, C.teal, 0.42], [d.fat.es, C.navy, 0.3]].map(([e, c, h]) => (
              <g key={String(c)}>
                <line x1={sx(e as number)} x2={sx(e as number)} y1={sy(0)} y2={sy(ymax * (h as number))} stroke={c as string} strokeDasharray="3 3" strokeWidth={1.6} />
                <text x={sx(e as number) + 5} y={sy(ymax * (h as number)) + 4} fontSize={11} fontWeight={700} fill={C.ink}>ES {usd(e as number)}</text>
              </g>
            ))}
          </>
        )}
      </XY>
      <Callout color={C.burgundy}>Same VaR, but the fat-tailed portfolio loses <b>{usd(d.fat.es)}</b> on average in its worst 5% of days versus <b>{usd(d.normal.es)}</b>. VaR alone would call them equally risky.</Callout>
    </Frame>
  );
}

// ── Figure 16: rolling stock-bond correlation ──────────────────────────────
const REGIMES = [["2007-12-01", "2009-06-30", "Global financial crisis"], ["2020-02-01", "2020-04-30", "COVID-19"], ["2022-01-01", "2022-12-31", "2022 inflation shock"]] as const;
function Fig16({ p, emp, ...f }: FigProps) {
  const a = p.bench || "SPY", b = p.bond || "IEF";
  if (!emp) return <Frame {...f}><NeedsData emp={emp} /></Frame>;
  const { t, v } = emp.roll; const pts = t.map((x, i) => [x, v[i]] as [number, number | null]).filter((q): q is [number, number] => q[1] != null);
  const last = pts[pts.length - 1], years = niceTicks(new Date(pts[0][0]).getUTCFullYear(), new Date(last[0]).getUTCFullYear(), 7).map((y) => Date.UTC(y, 0, 1)).filter((x) => x >= pts[0][0] && x <= last[0]);
  return (
    <Frame {...f} subtitle={f.subtitle || `12-month rolling correlation of monthly total returns, ${a} vs ${b}, ${mon(pts[0][0])} to ${mon(last[0])}`} source="Source: Yahoo Finance adjusted closes; CALC.">
      <XY h={330} m={{ t: 34, r: 60, b: 30, l: 44 }} x={{ domain: [pts[0][0], last[0]], ticks: years, fmt: (x) => String(new Date(x).getUTCFullYear()) }} y={{ domain: [-1, 1], ticks: [-1, -0.5, 0, 0.5, 1], fmt: (x) => x.toFixed(1) }} zero>
        {(sx, sy, _iw, ih) => (
          <>
            {(() => { let prev = -1e9, lvl = 0; return REGIMES.map(([s0, s1, lab]) => {
              const x0 = Math.max(sx(Date.parse(s0)), 0), x1 = Math.min(sx(Date.parse(s1)), sx(last[0])), mid = (x0 + x1) / 2;
              lvl = mid - prev < 120 ? 1 - lvl : 0; prev = mid;
              return x1 > 0 ? <g key={lab}><rect x={x0} y={0} width={Math.max(2, x1 - x0)} height={ih} fill={C.gold} fillOpacity={0.15} /><text x={mid} y={lvl ? -20 : -6} textAnchor="middle" fontSize={10.5} fontWeight={600} fill={C.sub}>{lab}</text></g> : null;
            }); })()}
            <path d={path(pts.map(([x, y]) => [sx(x), sy(y)]))} stroke={C.navy} strokeWidth={2} fill="none" />
            <circle cx={sx(last[0])} cy={sy(last[1])} r={4} fill={C.navy} />
            <text x={sx(last[0]) + 7} y={sy(last[1]) + 4} fontSize={11.5} fontWeight={700} fill={C.ink}>{last[1].toFixed(2)}</text>
            <text x={4} y={sy(0.92)} fontSize={10} fill={C.sub}>Stocks and bonds move together</text>
            <text x={4} y={sy(-0.88)} fontSize={10} fill={C.sub}>Bonds hedge stocks</text>
          </>
        )}
      </XY>
    </Frame>
  );
}

// ── Figure 17: portfolio report ────────────────────────────────────────────
function Fig17({ p, emp, ...f }: FigProps) {
  if (!emp) return <Frame {...f}><NeedsData emp={emp} /></Frame>;
  const cols = [["Technology", emp.reports.tech, C.navy], ["Cross-asset", emp.reports.cross, C.teal], [p.bench || "SPY", emp.reports.bench, C.gold]] as const;
  const cap = num(p, "capital", 100000);
  const rows: [string, (r: Report) => string][][] = [
    [["Cumulative total return", (r) => sgn(r.cum * 100)], ["Annualized geometric return", (r) => sgn(r.annGeo * 100)], ["Sharpe ratio", (r) => r.sharpe.toFixed(2)], ["Sortino ratio", (r) => r.sortino.toFixed(2)], [`Growth of ${usd(cap)}`, (r) => usd(cap * (1 + r.cum))]],
    [["Annualized volatility", (r) => pct(r.vol)], ["Market beta", (r) => r.beta.toFixed(2)], ["Maximum drawdown", (r) => sgn(r.maxDD * 100)], ["95% daily VaR", (r) => pct(r.var95, 2)], ["95% daily Expected Shortfall", (r) => pct(r.es95, 2)]],
  ];
  const step = Math.max(1, Math.floor(emp.growthT.length / 300)), idx = emp.growthT.map((_, i) => i).filter((i) => i % step === 0 || i === emp.growthT.length - 1);
  const gmax = Math.max(...cols.flatMap(([, r]) => r.growth)) * 1.05, gmin = Math.min(...cols.flatMap(([, r]) => r.growth)) * 0.95;
  const yrs = niceTicks(new Date(emp.from).getUTCFullYear(), new Date(emp.to).getUTCFullYear(), 6).map((y) => Date.UTC(y, 0, 1)).filter((x) => x >= emp.from && x <= emp.to);
  return (
    <Frame {...f} subtitle={f.subtitle || `${date(emp.from)} to ${date(emp.to)}, daily rebalanced equal weights, total return, risk-free: 3-month T-bill (avg ${pct(emp.rfMean)})`}
      source="Source: Yahoo Finance adjusted closes (dividends reinvested), FRED DTB3; CALC. VaR / ES: historical, daily, 95%." note={f.note}>
      <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 14 }}>Growth of {usd(cap)}</div>
      <XY h={170} m={{ t: 8, r: 150, b: 22, l: 58 }} x={{ domain: [emp.from, emp.to], ticks: yrs, fmt: (x) => String(new Date(x).getUTCFullYear()) }} y={{ domain: [gmin, gmax], ticks: niceTicks(gmin, gmax, 4), fmt: (v) => usd(v * cap) }}>
        {(sx, sy) => {
          // end labels, nudged apart so they never overlap
          const ys = cols.map(([, r], i) => ({ i, y: sy(r.growth[r.growth.length - 1]) })).sort((a, b) => a.y - b.y);
          for (let j = 1; j < ys.length; j++) ys[j].y = Math.max(ys[j].y, ys[j - 1].y + 13);
          const ly = (i: number) => ys.find((q) => q.i === i)!.y;
          return cols.map(([nm, r, c], i) => (
            <g key={nm}>
              <path d={path(idx.map((k) => [sx(emp.growthT[k]), sy(r.growth[k])]))} stroke={c} strokeWidth={2} fill="none" />
              <text x={sx(emp.to) + 6} y={ly(i) + 4} fontSize={10.5} fontWeight={700} fill={C.ink}>{nm} {usd(cap * r.growth[r.growth.length - 1])}</text>
            </g>
          ));
        }}
      </XY>
      <div style={{ display: "flex", gap: 20, marginTop: 10 }}>
        {(["Performance", "Risk"] as const).map((sec, si) => (
          <table key={sec} style={{ flex: 1, borderCollapse: "collapse", fontSize: 11.5 }}>
            <thead>
              <tr><th style={{ textAlign: "left", padding: "5px 4px", borderBottom: `1.5px solid ${C.navy}`, fontSize: 11.5 }}>{sec}</th>
                {cols.map(([nm]) => <th key={nm} style={{ textAlign: "right", padding: "5px 4px", borderBottom: `1.5px solid ${C.navy}`, color: C.ink, fontSize: 11, whiteSpace: "nowrap" }}>{nm === "Technology" ? "Tech" : nm === "Cross-asset" ? "Cross" : nm}</th>)}</tr>
            </thead>
            <tbody>{rows[si].map(([lab, fn]) => (
              <tr key={lab}><td style={{ padding: "5px 4px", borderBottom: `1px solid ${C.grid}`, color: C.sub }}>{lab}</td>
                {cols.map(([nm, r]) => <td key={nm} style={{ textAlign: "right", padding: "5px 4px", borderBottom: `1px solid ${C.grid}`, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fn(r)}</td>)}</tr>
            ))}</tbody>
          </table>
        ))}
      </div>
    </Frame>
  );
}

// ── Figure 18: allocation sweep ────────────────────────────────────────────
function Fig18({ emp, ...f }: FigProps) {
  if (!emp) return <Frame {...f}><NeedsData emp={emp} /></Frame>;
  const all = emp.sweep.flatMap((s) => s.pts.map((q) => q.vol)), t = niceTicks(Math.min(...all) * 0.85, Math.max(...all) * 1.05, 5);
  const cs = [C.navy, C.gold, C.teal];
  return (
    <Frame {...f} subtitle={f.subtitle || `Equal-weight technology portfolio with 0–100% moved into each asset; annualized volatility of daily returns, ${date(emp.from)} to ${date(emp.to)}`}
      note={f.note || "The historical minimum is not a recommended allocation or a prediction of future risk."} source="Source: Yahoo Finance adjusted closes; CALC.">
      <Legend items={emp.sweep.map((s, i) => ({ label: `Technology plus ${s.hedge}`, color: cs[i % cs.length] }))} />
      <XY h={330} x={{ domain: [0, 1], ticks: [0, 0.2, 0.4, 0.6, 0.8, 1], fmt: (v) => pct(v, 0), label: "Allocation moved out of technology" }} y={{ domain: [t[0], t[t.length - 1]], ticks: t, fmt: (v) => pct(v, 0), label: "Portfolio volatility" }}>
        {(sx, sy) => emp.sweep.map((s, i) => (
          <g key={s.hedge}>
            <path d={path(s.pts.map((q) => [sx(q.a), sy(q.vol)]))} stroke={cs[i % cs.length]} strokeWidth={2.4} fill="none" />
            <circle cx={sx(s.min.a)} cy={sy(s.min.vol)} r={5} fill="#fff" stroke={cs[i % cs.length]} strokeWidth={2.4} />
            <text x={sx(s.min.a)} y={sy(s.min.vol) + 20} textAnchor="middle" fontSize={11} fontWeight={700} fill={C.ink}>Min {pct(s.min.vol)} at {pct(s.min.a, 0)} {s.hedge}</text>
          </g>
        ))}
      </XY>
    </Frame>
  );
}

// ── Figure 19: screenshot frame ────────────────────────────────────────────
function Fig19({ image, p, ...f }: FigProps) {
  return (
    <Frame {...f}>
      <div style={{ border: `1px solid ${C.grid}`, borderRadius: 10, overflow: "hidden", boxShadow: "0 12px 32px rgba(12,27,56,0.12)" }}>
        <div style={{ height: 28, background: C.tint, display: "flex", alignItems: "center", gap: 6, padding: "0 12px", borderBottom: `1px solid ${C.grid}` }}>
          {["#e5e7eb", "#e5e7eb", "#e5e7eb"].map((c, i) => <span key={i} style={{ width: 9, height: 9, borderRadius: 9, background: c }} />)}
          <span style={{ marginLeft: 12, fontSize: 10.5, color: C.sub }}>{p.url || "crossasset-portfolio-analytics.vercel.app"}</span>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- data-URL screenshot is inlined so it exports with the figure */}
        {image ? <img src={image} alt="" style={{ display: "block", width: "100%" }} /> : <div style={{ height: 300, display: "grid", placeItems: "center", color: C.sub, fontSize: 13 }}>Upload a screenshot of the report (right panel)</div>}
      </div>
    </Frame>
  );
}

// ── Formula card ───────────────────────────────────────────────────────────
export const FORMULAS: { id: string; name: string; tex: string; where: [string, string][] }[] = [
  { id: "corr", name: "Pearson correlation", tex: "\\rho_{ij} = \\frac{\\operatorname{Cov}(R_i, R_j)}{\\sigma_i\\,\\sigma_j}", where: [["\\rho_{ij}", "correlation between assets i and j, from −1 to +1"], ["\\operatorname{Cov}(R_i,R_j)", "covariance of their returns"], ["\\sigma_i, \\sigma_j", "their individual volatilities"]] },
  { id: "pairs", name: "Number of pairs", tex: "\\text{pairs} = \\frac{n(n-1)}{2}", where: [["n", "number of holdings (20 → 190 pairs, 100 → 4,950)"]] },
  { id: "var2", name: "Two-asset portfolio variance", tex: "\\sigma_p^2 = w_1^2\\sigma_1^2 + w_2^2\\sigma_2^2 + 2\\,w_1 w_2\\,\\sigma_1\\sigma_2\\,\\rho_{12}", where: [["w_1, w_2", "portfolio weights"], ["\\sigma_1,\\sigma_2", "volatilities"], ["\\rho_{12}", "correlation — the interaction term"]] },
  { id: "matrix", name: "Portfolio variance (matrix form)", tex: "\\sigma_p^2 = \\mathbf{w}^{\\top}\\boldsymbol{\\Sigma}\\,\\mathbf{w}", where: [["\\mathbf{w}", "vector of portfolio weights"], ["\\boldsymbol{\\Sigma}", "covariance matrix of asset returns"]] },
  { id: "equal", name: "Equal-weight portfolio volatility", tex: "\\sigma_p = \\sigma\\sqrt{\\frac{1 + (n-1)\\rho}{n}} \\;\\xrightarrow{\\;n\\to\\infty\\;}\\; \\sigma\\sqrt{\\rho}", where: [["n", "number of holdings"], ["\\sigma", "individual volatility"], ["\\rho", "average pairwise correlation"]] },
  { id: "beta", name: "Market beta", tex: "\\beta = \\frac{\\operatorname{Cov}(R_p, R_m)}{\\operatorname{Var}(R_m)}", where: [["R_p", "portfolio (or stock) return"], ["R_m", "benchmark return"]] },
  { id: "rc", name: "Risk contribution", tex: "RC_i = \\frac{w_i\\,(\\boldsymbol{\\Sigma}\\mathbf{w})_i}{\\mathbf{w}^{\\top}\\boldsymbol{\\Sigma}\\,\\mathbf{w}}, \\qquad \\sum_i RC_i = 100\\%", where: [["w_i", "weight of asset i"], ["(\\boldsymbol{\\Sigma}\\mathbf{w})_i", "covariance of asset i with the portfolio"]] },
  { id: "sharpe", name: "Sharpe ratio", tex: "\\text{Sharpe} = \\frac{\\mathbb{E}[R_p] - R_f}{\\sigma_p}", where: [["R_f", "risk-free rate"], ["\\sigma_p", "portfolio volatility"]] },
  { id: "sortino", name: "Sortino ratio", tex: "\\text{Sortino} = \\frac{\\mathbb{E}[R_p] - T}{\\sqrt{\\tfrac{1}{N}\\sum_t \\min(R_t - T,\\,0)^2}}", where: [["T", "target return (often 0 or the risk-free rate)"], ["\\text{denominator}", "downside deviation"]] },
  { id: "es", name: "Value at Risk and Expected Shortfall", tex: "\\mathrm{VaR}_\\alpha = -q_{1-\\alpha}(R), \\qquad \\mathrm{ES}_\\alpha = -\\,\\mathbb{E}\\left[R \\mid R \\le q_{1-\\alpha}\\right]", where: [["\\alpha", "confidence level (e.g. 95%)"], ["q_{1-\\alpha}", "the (1 − α) quantile of returns"]] },
];
function FormulaFig({ p, ...f }: FigProps) {
  const preset = FORMULAS.find((x) => x.id === p.preset) ?? FORMULAS[0];
  const tex = p.tex || preset.tex;
  return (
    <Frame {...f} num={f.num} title={f.title || preset.name}>
      <div style={{ background: C.tint, borderRadius: 8, padding: "26px 16px", textAlign: "center", color: C.ink }}><TeX src={tex} display size={24} /></div>
      {!p.tex && preset.where.length > 0 && (
        <div style={{ marginTop: 14, display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 14px", fontSize: 13, alignItems: "baseline" }}>
          {preset.where.map(([s, d]) => <Fragment key={s}><span style={{ textAlign: "right" }}><TeX src={s} /></span><span style={{ color: C.sub }}>{d}</span></Fragment>)}
        </div>
      )}
    </Frame>
  );
}

// ── Cover & Note ───────────────────────────────────────────────────────────
// Covers are image-only (Substack supplies the title). Every style is drawn from the article's real
// correlation matrix when data has loaded, so the picture is the argument: one cluster, not five bets.
export const COVER_STYLES = [
  { id: "gravity", name: "Gravity — correlation map, tech collapses into one star" },
  { id: "eclipse", name: "Eclipse — five holdings overlap into one" },
  { id: "streak", name: "Streak — 2,000 days of returns moving as one" },
  { id: "matrix", name: "Matrix — the correlation grid (classic)" },
] as const;
export const COVER_PALETTES = [
  { id: "ice", name: "Ice (navy / electric blue)" },
  { id: "ember", name: "Ember (black / molten orange)" },
  { id: "acid", name: "Acid (black / neon green)" },
  { id: "violet", name: "Violet (ink / magenta)" },
] as const;
const PAL: Record<string, { bg0: string; bg1: string; hot: string; glow: string; dim: string; alt: string }> = {
  ice: { bg0: "#040b1c", bg1: "#0f2a5c", hot: "#f2f7ff", glow: "#4f94ff", dim: "#8fb3e8", alt: "#7ee0ff" },
  ember: { bg0: "#090505", bg1: "#341208", hot: "#fff6ea", glow: "#ff6a1f", dim: "#d6a07c", alt: "#ffc23d" },
  acid: { bg0: "#030807", bg1: "#0b2a22", hot: "#f3fff4", glow: "#2bff9e", dim: "#7fcfb4", alt: "#d4ff3a" },
  violet: { bg0: "#07040f", bg1: "#2a0d44", hot: "#fff2fb", glow: "#ff3fb4", dim: "#b49ad8", alt: "#7a6bff" },
};
const H_COVER = 410;
function uni(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rgba = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`; };

/** Classical MDS to 2-D on correlation distance √(2(1−ρ)); power iteration, deterministic. */
function mds2(m: number[][]): [number, number][] {
  const n = m.length, D2 = m.map((r) => r.map((v) => 2 * (1 - v)));
  const rm = D2.map((r) => r.reduce((a, b) => a + b, 0) / n), gm = rm.reduce((a, b) => a + b, 0) / n;
  const B = D2.map((r, i) => r.map((v, j) => -0.5 * (v - rm[i] - rm[j] + gm)));
  const eig = (M: number[][], seed: number) => {
    let v = Array.from({ length: n }, (_, i) => Math.sin(i * 1.7 + seed) + 1.1);
    let lam = 0;
    for (let it = 0; it < 200; it++) {
      const w = M.map((r) => r.reduce((a, x, j) => a + x * v[j], 0));
      const nn = Math.hypot(...w) || 1; lam = nn; v = w.map((x) => x / nn);
    }
    return { v, lam };
  };
  const e1 = eig(B, 0.3);
  const B2 = B.map((r, i) => r.map((x, j) => x - e1.lam * e1.v[i] * e1.v[j]));
  const e2 = eig(B2, 2.1);
  return e1.v.map((x, i) => [x * Math.sqrt(Math.max(e1.lam, 0)), e2.v[i] * Math.sqrt(Math.max(e2.lam, 0))]);
}

function CoverDefs({ c }: { c: (typeof PAL)[string] }) {
  return (
    <defs>
      <filter id="cv-blur-s" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2" /></filter>
      <filter id="cv-blur-m" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="9" /></filter>
      <filter id="cv-grain" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="n" />
        <feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.55 0" />
      </filter>
      <radialGradient id="cv-orb"><stop offset="0%" stopColor={c.hot} stopOpacity={1} /><stop offset="18%" stopColor={c.glow} stopOpacity={0.75} /><stop offset="55%" stopColor={c.glow} stopOpacity={0.14} /><stop offset="100%" stopColor={c.glow} stopOpacity={0} /></radialGradient>
      <radialGradient id="cv-soft"><stop offset="0%" stopColor={c.glow} stopOpacity={0.55} /><stop offset="100%" stopColor={c.glow} stopOpacity={0} /></radialGradient>
      <radialGradient id="cv-alt"><stop offset="0%" stopColor={c.alt} stopOpacity={0.35} /><stop offset="100%" stopColor={c.alt} stopOpacity={0} /></radialGradient>
    </defs>
  );
}
const Grain = ({ op = 0.07 }: { op?: number }) => <rect width={W} height={H_COVER} filter="url(#cv-grain)" opacity={op} style={{ mixBlendMode: "overlay" }} />;
const Stars = ({ c, seed = 11, n = 140 }: { c: (typeof PAL)[string]; seed?: number; n?: number }) => {
  const u = uni(seed);
  return <g>{Array.from({ length: n }, (_, i) => { const r = u() ** 3 * 1.3 + 0.25; return <circle key={i} cx={u() * W} cy={u() * H_COVER} r={r} fill={c.hot} opacity={0.08 + u() * 0.35} />; })}</g>;
};

export function Cover({ p, emp }: { p: Params; brand: Brand; emp: Empirical | null }) {
  const style = p.style || "gravity", c = PAL[p.palette || "ice"] ?? PAL.ice;
  const raw = emp?.allNames ?? ["NVDA", "AMD", "AVGO", "MSFT", "META", "SPY", "VEA", "IWM", "IEF", "GLD"];
  const N = raw.length, nT = emp ? Math.min(N, strs(p, "tech", raw.slice(0, 5)).length) : 5;
  const corr = (a: number, b: number) => emp?.allCorr ? emp.allCorr[a][b] : a === b ? 1 : (a < nT) === (b < nT) ? (a < nT ? 0.72 : 0.12 + 0.1 * Math.cos(a * 3 + b)) : 0.05 + 0.08 * Math.sin(a + b * 2);
  const M = Array.from({ length: N }, (_, i) => Array.from({ length: N }, (_, j) => corr(i, j)));
  const techAvg = emp?.techAvg ?? 0.72;
  const wrap = (children: ReactNode) => (
    <div style={{ width: W, height: H_COVER, background: c.bg0, position: "relative", overflow: "hidden" }}>
      <svg width={W} height={H_COVER} style={{ position: "absolute", inset: 0 }}><CoverDefs c={c} />{children}<Grain /></svg>
    </div>
  );

  if (style === "matrix") return <MatrixCover c={c} M={M} nT={nT} hasData={!!emp?.allCorr} />;

  if (style === "eclipse") {
    // Five discs, one per tech holding; the closer they sit, the more they overlap. Spacing ∝ (1 − average ρ).
    const cx = W * 0.62, cy = H_COVER * 0.5, R = 112, d = 8 + 95 * (1 - Math.max(0, Math.min(1, techAvg)));
    const discs = Array.from({ length: nT }, (_, i) => { const a = -Math.PI / 2 + (i / nT) * 2 * Math.PI; return [cx + d * Math.cos(a), cy + d * Math.sin(a)] as const; });
    const others = Array.from({ length: N - nT }, (_, k) => { const t = k / Math.max(1, N - nT - 1); return [70 + 150 * Math.sin(t * 2.6 + 0.3), 60 + t * (H_COVER - 120)] as const; });
    return wrap(<>
      <rect width={W} height={H_COVER} fill={`url(#cv-bg-e)`} />
      <defs><radialGradient id="cv-bg-e" cx={cx / W} cy={0.5} r={0.75}><stop offset="0%" stopColor={c.bg1} /><stop offset="100%" stopColor={c.bg0} /></radialGradient></defs>
      <Stars c={c} n={90} />
      {[1, 1.55, 2.2, 3].map((k, i) => <circle key={i} cx={cx} cy={cy} r={R * k} fill="none" stroke={c.dim} strokeOpacity={0.12 - i * 0.025} strokeWidth={1} strokeDasharray={i % 2 ? "2 6" : undefined} />)}
      {others.map(([x, y], i) => <g key={`o${i}`}><circle cx={x} cy={y} r={30} fill="none" stroke={c.dim} strokeOpacity={0.35} /><circle cx={x} cy={y} r={30} fill={rgba(c.dim, 0.06)} /><circle cx={x} cy={y} r={2.2} fill={c.dim} opacity={0.8} /></g>)}
      <circle cx={cx} cy={cy} r={R * 1.9} fill="url(#cv-soft)" opacity={0.6} />
      {discs.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={R} fill={rgba(i % 2 ? c.alt : c.glow, 0.2)} style={{ mixBlendMode: "screen" }} />)}
      {discs.map(([x, y], i) => <circle key={`r${i}`} cx={x} cy={y} r={R} fill="none" stroke={c.hot} strokeOpacity={0.55} strokeWidth={1.2} />)}
      <circle cx={cx} cy={cy} r={Math.max(40, (R - d) * 1.3)} fill="url(#cv-orb)" filter="url(#cv-blur-s)" opacity={0.95} />
      <circle cx={cx} cy={cy} r={4} fill={c.hot} />
      <rect width={W} height={H_COVER} fill={`url(#cv-vig)`} />
      <defs><radialGradient id="cv-vig" cx={0.58} cy={0.5} r={0.8}><stop offset="55%" stopColor={c.bg0} stopOpacity={0} /><stop offset="100%" stopColor={c.bg0} stopOpacity={0.85} /></radialGradient></defs>
    </>);
  }

  if (style === "streak") {
    // Two clouds of standardized daily returns: the tech pair (ρ from data) as a blazing diagonal streak,
    // a cross-asset pair (ρ from data) as a diffuse round haze behind it.
    const rT = emp?.allCorr ? Math.min(0.97, emp.allCorr[0][1]) : 0.8;
    const rX = emp?.allCorr && N - nT >= 2 ? emp.allCorr[nT][nT + 1] : 0.05;
    const z = rng(42), u = uni(9), ang = -0.42;
    const cloud = (rho: number, n: number) => Array.from({ length: n }, () => { const a = z(), b = z(); const x = a, y = rho * a + Math.sqrt(1 - rho * rho) * b; const s = (x + y) / Math.SQRT2, d = (y - x) / Math.SQRT2; return [s, d] as const; });
    const place = (s: number, d: number, sx: number, sy: number, ox: number, oy: number) => { const X = s * sx, Y = d * sy; return [ox + X * Math.cos(ang) - Y * Math.sin(ang), oy + X * Math.sin(ang) + Y * Math.cos(ang)] as const; };
    const haze = cloud(rX, 900), core = cloud(rT, 1600);
    return wrap(<>
      <defs><linearGradient id="cv-bg-s" x1="0" y1="1" x2="1" y2="0"><stop offset="0%" stopColor={c.bg0} /><stop offset="60%" stopColor={c.bg1} /><stop offset="100%" stopColor={c.bg0} /></linearGradient></defs>
      <rect width={W} height={H_COVER} fill="url(#cv-bg-s)" />
      <g>{haze.map(([s, d], i) => { const [x, y] = place(s, d, 95, 95, W * 0.3, H_COVER * 0.55); return <circle key={i} cx={x} cy={y} r={0.6 + u() * 1.1} fill={c.dim} opacity={0.12 + u() * 0.2} />; })}</g>
      <g filter="url(#cv-blur-m)" opacity={0.85}>{core.filter((_, i) => i % 3 === 0).map(([s, d], i) => { const [x, y] = place(s, d, 175, 120, W * 0.56, H_COVER * 0.5); return <circle key={i} cx={x} cy={y} r={3.2} fill={c.glow} opacity={0.35} />; })}</g>
      <g>{core.map(([s, d], i) => { const [x, y] = place(s, d, 175, 120, W * 0.56, H_COVER * 0.5); const hot = u() < Math.exp(-((d / 0.32) ** 2)) * Math.exp(-((s / 1.5) ** 2)); return <circle key={i} cx={x} cy={y} r={hot ? 1.6 : 0.7 + u() * 1.3} fill={hot ? c.hot : u() > 0.85 ? c.alt : c.glow} opacity={hot ? 0.9 : 0.35 + u() * 0.5} />; })}</g>
      <ellipse cx={W * 0.56} cy={H_COVER * 0.5} rx={260} ry={26} fill="url(#cv-soft)" opacity={0.7} transform={`rotate(${(ang * 180) / Math.PI} ${W * 0.56} ${H_COVER * 0.5})`} filter="url(#cv-blur-m)" />
      <line x1={0} y1={H_COVER * 0.5 + W * 0.56 * Math.tan(-ang)} x2={W} y2={H_COVER * 0.5 - W * 0.44 * Math.tan(-ang)} stroke={c.hot} strokeOpacity={0.1} strokeWidth={1} />
      <rect width={W} height={H_COVER} fill="url(#cv-vig-s)" />
      <defs><radialGradient id="cv-vig-s" cx={0.56} cy={0.5} r={0.8}><stop offset="50%" stopColor={c.bg0} stopOpacity={0} /><stop offset="100%" stopColor={c.bg0} stopOpacity={0.8} /></radialGradient></defs>
    </>);
  }

  // gravity: the real correlation map. Highly correlated assets sit together, so the tech names fuse into one star
  // while the cross-asset holdings spread out as separate bodies.
  // Rotate so the cross-asset bodies trail off to the left of the tech star, then fit the whole map in frame.
  const xy0 = mds2(M), mean2 = (q: [number, number][]) => [q.reduce((a, b) => a + b[0], 0) / q.length, q.reduce((a, b) => a + b[1], 0) / q.length];
  const [tcx, tcy] = mean2(xy0.slice(0, nT)), [ccx, ccy] = N > nT ? mean2(xy0.slice(nT)) : [tcx - 1, tcy];
  const rot = Math.PI * 1.06 - Math.atan2(ccy - tcy, ccx - tcx), cr = Math.cos(rot), sr = Math.sin(rot);
  const xy = xy0.map(([x, y]) => [(x - tcx) * cr - (y - tcy) * sr, (x - tcx) * sr + (y - tcy) * cr] as const);
  const minX = Math.min(...xy.map((q) => q[0])), maxY = Math.max(...xy.map((q) => Math.abs(q[1])), 1e-6);
  const fx = W * 0.66, fy = H_COVER * 0.54;
  const sc = Math.min((fx - 70) / Math.max(-minX, 1e-6), (H_COVER * 0.42) / maxY);
  const P = xy.map(([x, y]) => [fx + x * sc, fy + y * sc] as const);
  const u = uni(5);
  return wrap(<>
    <defs><radialGradient id="cv-bg-g" cx={fx / W} cy={fy / H_COVER} r={0.85}><stop offset="0%" stopColor={c.bg1} /><stop offset="70%" stopColor={c.bg0} /></radialGradient></defs>
    <rect width={W} height={H_COVER} fill="url(#cv-bg-g)" />
    <Stars c={c} n={170} />
    {[40, 85, 140, 205, 280, 370, 470].map((r, i) => <ellipse key={i} cx={fx} cy={fy} rx={r} ry={r * 0.62} fill="none" stroke={i % 3 === 1 ? c.alt : c.dim} strokeOpacity={0.16 - i * 0.015} strokeWidth={i % 2 ? 0.8 : 1.2} strokeDasharray={i % 2 ? "1 7" : undefined} transform={`rotate(-14 ${fx} ${fy})`} />)}
    {P.map((a, i) => P.map((b, j) => {
      if (j <= i) return null;
      const r = M[i][j], tech = i < nT && j < nT;
      if (!tech && r < 0.15) return null;
      return <line key={`${i}-${j}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={tech ? c.hot : c.dim} strokeOpacity={tech ? 0.5 : 0.08 + 0.4 * r * r} strokeWidth={tech ? 1.4 : 0.8} />;
    }))}
    <circle cx={fx} cy={fy} r={260} fill="url(#cv-soft)" opacity={0.8} />
    <circle cx={fx} cy={fy} r={130} fill="url(#cv-orb)" />
    <defs><linearGradient id="cv-flare"><stop offset="0%" stopColor={c.alt} stopOpacity={0} /><stop offset="50%" stopColor={c.hot} stopOpacity={0.9} /><stop offset="100%" stopColor={c.alt} stopOpacity={0} /></linearGradient><linearGradient id="cv-flare-v" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={c.hot} stopOpacity={0} /><stop offset="50%" stopColor={c.hot} stopOpacity={0.9} /><stop offset="100%" stopColor={c.hot} stopOpacity={0} /></linearGradient></defs>
    <ellipse cx={fx} cy={fy} rx={330} ry={1.6} fill="url(#cv-flare)" />
    <ellipse cx={fx} cy={fy} rx={180} ry={7} fill="url(#cv-flare)" opacity={0.35} filter="url(#cv-blur-s)" />
    <ellipse cx={fx} cy={fy} rx={1.2} ry={90} fill="url(#cv-flare-v)" opacity={0.5} />
    {P.slice(nT).map(([x, y], k) => {
      const s = 0.8 + u() * 0.6;
      return <g key={k}><circle cx={x} cy={y} r={30 * s} fill="url(#cv-alt)" /><circle cx={x} cy={y} r={9 * s} fill="none" stroke={c.dim} strokeOpacity={0.45} /><circle cx={x} cy={y} r={3.2 * s} fill={c.dim} /></g>;
    })}
    {P.slice(0, nT).map(([x, y], i) => <g key={`t${i}`}><circle cx={x} cy={y} r={14} fill={c.glow} opacity={0.45} filter="url(#cv-blur-s)" /><circle cx={x} cy={y} r={4.6} fill={c.hot} /></g>)}
    <circle cx={fx} cy={fy} r={2.5} fill="#fff" />
    <rect width={W} height={H_COVER} fill="url(#cv-vig-g)" />
    <defs><radialGradient id="cv-vig-g" cx={fx / W} cy={fy / H_COVER} r={0.9}><stop offset="50%" stopColor={c.bg0} stopOpacity={0} /><stop offset="100%" stopColor={c.bg0} stopOpacity={0.9} /></radialGradient></defs>
  </>);
}

function MatrixCover({ c, M, nT, hasData }: { c: (typeof PAL)[string]; M: number[][]; nT: number; hasData: boolean }) {
  // The original cover: the full correlation matrix, cross-asset faded into the dark, the technology cluster lit.
  const N = M.length;
  const ord = [...Array.from({ length: N - nT }, (_, k) => nT + k), ...Array.from({ length: nT }, (_, k) => k)];
  const cs = 62, x0 = 110, y0 = -190, bg = c.bg0;
  return (
    <div style={{ width: W, height: H_COVER, background: bg, position: "relative", overflow: "hidden", fontFamily: SELL }}>
      <svg width={W} height={H_COVER} style={{ position: "absolute", inset: 0 }}>
        <rect width={W} height={H_COVER} fill={bg} />
        {ord.map((a, i) => ord.map((b, j) => {
          const v = M[a][b], tech = a < nT && b < nT, diag = i === j;
          const al = diag ? 0.06 : tech ? 0.3 + 0.75 * Math.min(1, Math.abs(v)) : 0.05 + 0.3 * Math.min(1, Math.abs(v));
          return (
            <g key={`${i}-${j}`}>
              <rect x={x0 + j * cs} y={y0 + i * cs} width={cs - 3} height={cs - 3} fill={rgba(tech && !diag ? c.dim : c.glow, tech && !diag ? Math.min(1, al) : al)} />
              {hasData && <text x={x0 + j * cs + (cs - 3) / 2} y={y0 + i * cs + (cs - 3) / 2 + 4.5} textAnchor="middle" fontSize={13} fontWeight={tech && !diag ? 600 : 400} fill={tech && !diag ? bg : "rgba(255,255,255,0.28)"} style={{ fontVariantNumeric: "tabular-nums" }}>{v.toFixed(2)}</text>}
            </g>
          );
        }))}
      </svg>
      <div style={{ position: "absolute", inset: 0, background: `linear-gradient(90deg, ${bg} 0%, ${rgba(bg, 0.75)} 22%, ${rgba(bg, 0)} 52%)` }} />
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(ellipse at 72% 62%, ${rgba(bg, 0)} 40%, ${rgba(bg, 0.55)} 75%, ${bg} 100%)` }} />
    </div>
  );
}
export function NoteCard({ p, brand, fig10 }: { p: Params; brand: Brand; fig10: Params }) {
  const s = riskSplit(fig10);
  return (
    <div style={{ width: 540, height: 675, background: "#fff", fontFamily: SELL, color: C.ink, padding: "44px 40px 30px", boxSizing: "border-box", display: "flex", flexDirection: "column" }}>
      <div style={{ fontSize: 13, color: C.sub, fontWeight: 600 }}>{p.kicker || "Portfolio analysis"}</div>
      <div style={{ fontSize: 30, fontWeight: 700, lineHeight: 1.15, marginTop: 14, letterSpacing: "-0.02em" }}>{p.line1 || `Two investments. ${Math.round(s.wA * 100)}% of your money in each.`}</div>
      <div style={{ fontSize: 30, fontWeight: 700, lineHeight: 1.15, marginTop: 10, color: C.ink, letterSpacing: "-0.02em" }}>{p.line2 || `One is responsible for ${Math.round(s.rcA * 100)}% of your portfolio's risk.`}</div>
      <div style={{ marginTop: 34 }}><SplitBars p={fig10} big /></div>
      <div style={{ marginTop: "auto", display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: `1px solid ${C.grid}`, paddingTop: 12, fontSize: 11, color: C.sub }}>
        <span>{p.footer || `Asset A ${pct(s.vA, 0)} vol, Asset B ${pct(s.vB, 0)} vol, uncorrelated`}</span>
        {brand.show && <span style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600, color: C.ink }}>{brand.showLogo && <span style={{ display: "inline-flex", transform: "scale(0.6)", transformOrigin: "right center", width: 20 }}><CrossAssetLogo variant="mark" color="dark" /></span>}{brand.tagline}</span>}
      </div>
    </div>
  );
}

// ── Tables ─────────────────────────────────────────────────────────────────
type Cell = string | { v: string; bar?: number; bold?: boolean; color?: string };
export function DataTable({ cols, rows, align, highlight, total, barColor = C.navy2 }: { cols: string[]; rows: Cell[][]; align?: ("l" | "r" | "c")[]; highlight?: number[]; total?: Cell[]; barColor?: string }) {
  const { k } = useContext(Format);
  const al = (j: number) => (align?.[j] === "l" || (!align && j === 0) ? "left" : align?.[j] === "c" ? "center" : "right") as "left" | "right" | "center";
  const cell = (c: Cell, j: number, bold?: boolean) => {
    const o = typeof c === "string" ? { v: c } : c;
    return (
      <td key={j} style={{ textAlign: al(j), padding: `${9 * k}px 12px`, fontVariantNumeric: "tabular-nums", fontWeight: o.bold || bold ? 700 : j === 0 ? 500 : 400, color: C.ink, position: "relative", whiteSpace: "nowrap" }}>
        {o.bar != null ? (
          <div style={{ display: "flex", alignItems: "center", gap: 10, justifyContent: "flex-end" }}>
            <div style={{ width: 150, height: 10 * k, background: C.tint, borderRadius: 2, overflow: "hidden", display: "flex", justifyContent: "flex-start" }}><div style={{ width: `${Math.max(0, Math.min(1, o.bar)) * 100}%`, background: o.color ?? barColor, opacity: 0.85 }} /></div>
            <span style={{ minWidth: 64 * k, display: "inline-block" }}>{o.v}</span>
          </div>
        ) : o.v}
      </td>
    );
  };
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 * k, fontFamily: SELL }}>
      <thead><tr style={{ borderTop: `2px solid ${C.navy}`, borderBottom: `1px solid ${C.navy}` }}>
        {cols.map((c, j) => <th key={j} style={{ textAlign: al(j), padding: `${8 * k}px 12px`, fontSize: 11.5 * k, color: C.sub, fontWeight: 700, whiteSpace: "nowrap" }}>{c}</th>)}
      </tr></thead>
      <tbody>{rows.map((r, i) => (
        <tr key={i} style={{ borderBottom: `1px solid ${C.grid}`, background: highlight?.includes(i) ? "#eef3fc" : undefined, boxShadow: highlight?.includes(i) ? `inset 3px 0 0 ${C.blue}` : undefined }}>{r.map((c, j) => cell(c, j))}</tr>
      ))}</tbody>
      {total && <tfoot><tr style={{ borderTop: `1.5px solid ${C.navy}`, borderBottom: `2px solid ${C.navy}` }}>{total.map((c, j) => cell(c, j, true))}</tr></tfoot>}
    </table>
  );
}
function T1({ p, ...f }: FigProps) {
  const N = num(p, "notional", 10000), vol = num(p, "vol", 30) / 100, rhos = list(p, "rhos", [0.9, 0, -0.9]);
  const v = rhos.map((r) => longShortVol(N, vol, r)), max = Math.max(...v), base = longShortVol(N, vol, 0);
  return (
    <Frame {...f} subtitle={f.subtitle || `${usd(N)} long one stock, ${usd(N)} short another; both ${pct(vol, 0)} annualized volatility. P&L volatility = N·σ·√(2 − 2ρ)`}>
      <DataTable cols={["Correlation between stocks", "Annualized P&L volatility", "vs. uncorrelated"]} align={["l", "r", "r"]} highlight={[v.indexOf(max)]}
        rows={rhos.map((r, i) => [sgn(r, 2, ""), { v: usd(v[i]), bar: v[i] / max, color: v[i] === max ? C.burgundy : undefined, bold: v[i] === max }, `${(v[i] / base).toFixed(2)}×`])} />
    </Frame>
  );
}
function T2({ p, ...f }: FigProps) {
  const n = Math.round(num(p, "n", 20)), vol = num(p, "vol", 30) / 100, rhos = list(p, "rhos", [0, 0.25, 0.5, 0.75, 1]);
  return (
    <Frame {...f} subtitle={f.subtitle || `${n} equally weighted stocks, each with ${pct(vol, 0)} annualized volatility. σₚ = σ·√((1 + (n − 1)ρ) / n)`}>
      <DataTable cols={["Average correlation", "Portfolio volatility", "Volatility removed by diversifying"]} align={["l", "r", "r"]}
        rows={rhos.map((r) => { const s2 = equalWeightVol(n, vol, r); return [r.toFixed(2), { v: pct(s2, 2), bar: s2 / vol }, { v: pct(1 - s2 / vol, 0), bold: 1 - s2 / vol > 0.5 }]; })} />
    </Frame>
  );
}
function T3({ p, ...f }: FigProps) {
  const names = strs(p, "categories", ["Speculative AI", "Growth technology", "Cyclical businesses", "Defensive equities"]), ws = list(p, "weights", [50, 30, 15, 5]), bs = list(p, "betas", [2.8, 1.6, 1.1, 0.7]);
  const contrib = names.map((_, i) => ((ws[i] ?? 0) / 100) * (bs[i] ?? 0)), beta = contrib.reduce((a, b) => a + b, 0), wsum = ws.reduce((a, b) => a + b, 0);
  return (
    <Frame {...f} subtitle={f.subtitle || "Hypothetical portfolio; portfolio beta is the weighted average of the category betas"} note={wsum !== 100 ? `Warning: weights sum to ${wsum}%.` : f.note}>
      <DataTable cols={["Investment category", "Weight", "Beta", "Contribution (weight × beta)"]} align={["l", "r", "r", "r"]}
        rows={names.map((nm, i) => [nm, `${ws[i] ?? 0}%`, (bs[i] ?? 0).toFixed(2), { v: contrib[i].toFixed(3), bar: contrib[i] / beta }])}
        total={["Portfolio", `${wsum}%`, "", { v: beta.toFixed(2), color: C.ink }]} />
    </Frame>
  );
}
function T4({ p, ...f }: FigProps) {
  const rf = num(p, "rf", 4), A = { r: num(p, "retA", 35), v: num(p, "volA", 65) }, B = { r: num(p, "retB", 12), v: num(p, "volB", 15) };
  const sA = (A.r - rf) / A.v, sB = (B.r - rf) / B.v, win = (x: number, y: number) => (x >= y ? { bold: true } : {});
  return (
    <Frame {...f} subtitle={f.subtitle || "Hypothetical annual estimates; Sharpe = (return − risk-free) / volatility"}>
      <DataTable cols={["Metric", "Portfolio A", "Portfolio B"]} highlight={[3]}
        rows={[["Average annual return", `${A.r}%`, `${B.r}%`], ["Annualized volatility", `${A.v}%`, `${B.v}%`], ["Risk-free rate", `${rf}%`, `${rf}%`], ["Sharpe ratio", { v: sA.toFixed(2), ...win(sA, sB) }, { v: sB.toFixed(2), ...win(sB, sA) }]]} />
    </Frame>
  );
}
function T5({ p, ...f }: FigProps) {
  const r = list(p, "returns", [8, 6, 5, 4, -10]), target = num(p, "target", 0);
  const s2 = sharpeSortino(r.map((x) => x / 100), target / 100), m = s2.mean * 100;
  return (
    <Frame {...f} subtitle={f.subtitle || `Hypothetical monthly returns; population standard deviation; downside measured below a ${target}% target`}>
      <DataTable cols={["Month", "Return", "Deviation from mean", "Squared", `Shortfall below ${target}%`, "Squared"]}
        rows={r.map((x, i) => { const d = x - m, sh = Math.min(x - target, 0); return [`M${i + 1}`, { v: sgn(x, 1), color: x < 0 ? C.burgundy : C.navy }, sgn(d, 1), (d * d).toFixed(2), sh ? { v: sgn(sh, 1), color: C.ink } : "–", sh ? (sh * sh).toFixed(2) : "–"]; })}
        total={[`Mean ${m.toFixed(1)}%`, "", `σ = ${(s2.sd * 100).toFixed(2)}%`, "", `DD = ${(s2.dd * 100).toFixed(2)}%`, ""]} />
      <div style={{ display: "flex", gap: 14, marginTop: 14 }}>
        {[["Monthly Sharpe", `${m.toFixed(1)}% / ${(s2.sd * 100).toFixed(2)}%`, s2.sharpe], ["Monthly Sortino", `${m.toFixed(1)}% / ${(s2.dd * 100).toFixed(2)}%`, s2.sortino]].map(([a, b, c]) => (
          <div key={a as string} style={{ flex: 1, background: C.tint, borderRadius: 6, padding: "10px 14px" }}>
            <div style={{ fontSize: 12, color: C.sub, fontWeight: 600 }}>{a as string}</div>
            <div style={{ fontSize: 13, marginTop: 2 }}>{b as string} = <b style={{ fontSize: 18 }}>{(c as number).toFixed(2)}</b></div>
          </div>
        ))}
      </div>
    </Frame>
  );
}
function T6({ p, ...f }: FigProps) {
  const pnl = list(p, "scenarios", DEFAULT_SCEN).sort((a, b) => a - b), c = num(p, "confidence", 90) / 100, r = scenarioVarEs(pnl, c);
  const rows = pnl.slice(0, Math.min(pnl.length, r.k + 3));
  return (
    <Frame {...f} subtitle={f.subtitle || `Worst one-day scenarios of ${pnl.length}, equally weighted; $100,000 portfolio; ${Math.round(c * 100)}% confidence`} note={f.note || "Scenarios are hypothetical, defined for illustration."}>
      <DataTable cols={["Rank (worst first)", "Scenario P&L", "In worst " + Math.round((1 - c) * 100) + "%?"]} highlight={rows.map((_, i) => i).filter((i) => i < r.k)}
        rows={rows.map((v, i) => [`#${i + 1}`, { v: usd(v), color: i < r.k ? C.burgundy : C.navy, bold: i < r.k }, i < r.k ? "Yes, tail" : i === r.k ? "VaR threshold" : "No"])}
        total={[`${Math.round(c * 100)}% VaR = ${usd(r.var)}`, `ES = ${usd(r.es)}`, `(${r.tail.map((x) => usd(x)).join(" + ")}) / ${r.k}`]} />
    </Frame>
  );
}
function T7({ p, ...f }: FigProps) {
  const ns = list(p, "ns", [2, 5, 10, 20, 50, 100, 500]), max = pairs(Math.max(...ns));
  return (
    <Frame {...f} subtitle={f.subtitle || "Unique pairs of holdings = n(n − 1) / 2, each one a correlation to estimate"}>
      <DataTable cols={["Holdings (n)", "Unique pairs", ""]} align={["l", "r", "r"]} rows={ns.map((n) => [String(n), pairs(n).toLocaleString("en-US"), { v: "", bar: Math.sqrt(pairs(n) / max) }])} />
    </Frame>
  );
}

export const RENDER: Record<string, (props: FigProps) => ReactNode> = {
  t1: T1, t2: T2, t3: T3, t4: T4, t5: T5, t6: T6, t7: T7,
  f1: Fig1, f2: Fig2, f3: Fig3, f3g: Fig3Anim, f4: Fig4, f5: Fig5, f6: Fig6, f7: Fig7, f8: Fig8, f9: Fig9, f10: Fig10,
  f11: Fig11, f12: Fig12, f13: Fig13, f14: Fig14, f15: Fig15, f16: Fig16, f17: Fig17, f18: Fig18, f19: Fig19, formula: FormulaFig,
};
export { mean };
