"use client";

// Free-form chart renderer in the Substack Studio house style (same Frame, palette, type and Notes sizing as
// the article figures), so a chart built from a Note's numbers looks like it belongs next to Exhibit 1–19.

import { forwardRef, useContext, type ReactNode } from "react";
import { C, Format, Frame, W, niceTicks, type Brand } from "@/components/substack/figures";
import type { FreeSpec } from "@/lib/graphs/freeform-types";

const SELL = "'Helvetica Neue', Helvetica, Arial, sans-serif";
const PALETTE = [C.navy, "#7f9cc7", "#a7adb6", C.blue, "#5b6b82", "#c8cdd5"];
const ACCENT = C.navy, MUTED = "#b7c1d1";

export function fmtVal(v: number | null | undefined, unit: FreeSpec["unit"], d: number, signed = false) {
  if (v == null || !isFinite(v)) return "";
  const s = signed && v > 0 ? "+" : v < 0 ? "−" : "";
  const a = Math.abs(v);
  if (unit === "$") {
    const [k, suf] = a >= 1e12 ? [1e12, "T"] : a >= 1e9 ? [1e9, "B"] : a >= 1e6 ? [1e6, "M"] : a >= 1e4 ? [1e3, "K"] : [1, ""];
    const x = a / k;
    return `${s}$${x.toFixed(suf ? (x >= 100 ? 0 : x >= 10 ? Math.min(d, 1) : Math.max(1, Math.min(d, 2))) : a < 10 ? 2 : 0)}${suf}`;
  }
  const n = a.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  return `${s}${n}${unit === "%" ? "%" : unit === "x" ? "x" : unit === "bp" ? "bp" : unit === "pp" ? "pp" : ""}`;
}

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
function dateTick(s: string, spanDays: number) {
  const d = new Date(`${s}T00:00:00Z`);
  return spanDays > 540 ? d.toLocaleDateString("en-US", { year: "numeric", timeZone: "UTC" })
    : d.toLocaleDateString("en-US", { month: "short", ...(spanDays > 120 ? { year: "2-digit" } : { day: "numeric" }), timeZone: "UTC" });
}

function prepare(s: FreeSpec) {
  const cat = !["line", "area", "scatter", "waterfall"].includes(s.type);
  if (!cat || s.sort === "none" || !s.series[0]) return s;
  const idx = s.labels.map((_, i) => i).sort((a, b) => ((s.series[0].values[a] ?? -Infinity) - (s.series[0].values[b] ?? -Infinity)) * (s.sort === "asc" ? 1 : -1));
  return { ...s, labels: idx.map((i) => s.labels[i]), series: s.series.map((x) => ({ ...x, values: idx.map((i) => x.values[i] ?? null) })) };
}

function Legend({ items }: { items: { name: string; color: string }[] }) {
  const { k } = useContext(Format);
  if (items.length < 2) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 18px", fontSize: 11.5 * k, color: C.ink, marginBottom: 8 }}>
      {items.map((i) => <span key={i.name} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, background: i.color }} />{i.name}</span>)}
    </div>
  );
}

function domain(vals: number[], incl0 = true): [number, number, number[]] {
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (incl0) { lo = Math.min(0, lo); hi = Math.max(0, hi); }
  if (lo === hi) { hi = lo + 1; }
  const pad = (hi - lo) * 0.04;
  const t = niceTicks(incl0 && lo === 0 ? 0 : lo - pad, hi + pad, 5);
  return [t[0], t[t.length - 1], t];
}

function Body({ s }: { s: FreeSpec }) {
  const { k, tall } = useContext(Format);
  const iwFull = W - 64;
  const fs = 10.5 * k;
  const d = Math.max(0, Math.min(4, s.decimals));
  const all = s.series.flatMap((x) => x.values).filter((v): v is number => v != null && isFinite(v));
  if (s.refLine != null) all.push(s.refLine);
  const hl = new Set(s.highlight);
  const colorFor = (label: string, si: number) => (s.series.length > 1 ? PALETTE[si % PALETTE.length] : hl.size ? (hl.has(label) ? ACCENT : MUTED) : ACCENT);
  if (!all.length && s.type !== "stat") return <div style={{ height: 120, display: "flex", alignItems: "center", justifyContent: "center", color: C.muted, fontSize: 12 }}>No data yet</div>;

  if (s.type === "stat") {
    const items = s.labels.map((l, i) => ({ l, v: s.series[0]?.values[i] ?? null })).slice(0, 4);
    return (
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, items.length)}, 1fr)`, gap: 16, padding: "18px 0 8px" }}>
        {items.map((it) => (
          <div key={it.l} style={{ borderTop: `3px solid ${hl.size && !hl.has(it.l) ? MUTED : ACCENT}`, paddingTop: 12 }}>
            <div style={{ fontSize: 40 * k, fontWeight: 700, letterSpacing: "-0.02em", color: C.ink, lineHeight: 1.05 }}>{fmtVal(it.v, s.unit, d)}</div>
            <div style={{ fontSize: 12.5 * k, color: C.ink, marginTop: 6, lineHeight: 1.35 }}>{it.l}</div>
          </div>
        ))}
      </div>
    );
  }

  // Horizontal layouts: hbar, dumbbell
  if (s.type === "hbar" || s.type === "dumbbell") {
    const n = s.labels.length, row = Math.round(30 * k), lw = Math.min(210, Math.max(90, Math.max(...s.labels.map((l) => l.length)) * 6.6 * k));
    const m = { t: 6, r: 64, b: 26, l: lw };
    const iw = iwFull - m.l - m.r, h = m.t + m.b + n * row;
    const [lo, hi, ticks] = domain(all, s.type === "hbar");
    const sx = (v: number) => ((v - lo) / (hi - lo)) * iw;
    return (
      <>
        {s.type === "dumbbell" && <Legend items={s.series.slice(0, 2).map((x, i) => ({ name: x.name, color: i ? ACCENT : MUTED }))} />}
        <svg width={iwFull} height={h} style={{ display: "block", fontFamily: SELL, overflow: "visible" }}>
          <g transform={`translate(${m.l},${m.t})`}>
            {ticks.map((t) => <g key={t}><line x1={sx(t)} x2={sx(t)} y1={0} y2={n * row} stroke={C.grid} /><text x={sx(t)} y={n * row + 15 * k} fontSize={fs} textAnchor="middle" fill={C.sub}>{fmtVal(t, s.unit, t % 1 ? 1 : 0)}</text></g>)}
            {lo < 0 && <line x1={sx(0)} x2={sx(0)} y1={0} y2={n * row} stroke={C.navy} />}
            {s.labels.map((l, i) => {
              const y = i * row, cy = y + row / 2;
              const lab = <text x={-10} y={cy + 4} fontSize={11 * k} textAnchor="end" fill={C.ink} fontWeight={hl.has(l) ? 700 : 400}>{l}</text>;
              if (s.type === "dumbbell") {
                const a = s.series[0]?.values[i], b = s.series[1]?.values[i];
                return <g key={l}>{lab}{a != null && b != null && <line x1={sx(a)} x2={sx(b)} y1={cy} y2={cy} stroke={C.gray} strokeWidth={3} />}
                  {a != null && <circle cx={sx(a)} cy={cy} r={5.5} fill={MUTED} />}{b != null && <circle cx={sx(b)} cy={cy} r={5.5} fill={ACCENT} />}
                  {b != null && <text x={Math.max(sx(a ?? b), sx(b)) + 10} y={cy + 4} fontSize={fs} fill={C.ink}>{fmtVal(b, s.unit, d)}</text>}</g>;
              }
              const v = s.series[0]?.values[i]; if (v == null) return <g key={l}>{lab}</g>;
              const x0 = sx(Math.max(lo, 0)), x1 = sx(v);
              return <g key={l}>{lab}<rect x={Math.min(x0, x1)} y={y + row * 0.18} width={Math.max(1, Math.abs(x1 - x0))} height={row * 0.64} fill={colorFor(l, 0)} />
                <text x={v >= 0 ? x1 + 6 : x1 - 6} y={cy + 4} fontSize={fs} textAnchor={v >= 0 ? "start" : "end"} fill={C.ink} fontWeight={hl.has(l) ? 700 : 400}>{fmtVal(v, s.unit, d, lo < 0)}</text></g>;
            })}
            {s.refLine != null && <g><line x1={sx(s.refLine)} x2={sx(s.refLine)} y1={-4} y2={n * row} stroke={C.ink} strokeDasharray="4 3" /><text x={sx(s.refLine) + 4} y={-6} fontSize={fs} fill={C.ink}>{s.refLabel || fmtVal(s.refLine, s.unit, d)}</text></g>}
          </g>
        </svg>
      </>
    );
  }

  // Vertical XY layouts
  const h = Math.round(320 * tall), m = { t: 14, r: s.type === "line" || s.type === "area" ? 70 : 14, b: 30, l: 50 };
  const iw = iwFull - m.l - m.r, ih = h - m.t - m.b;
  const n = s.labels.length;
  const stackTotals = s.type === "stacked" ? s.labels.map((_, i) => s.series.reduce((a, x) => a + Math.max(0, x.values[i] ?? 0), 0)) : [];
  let cum = 0; const wf = s.type === "waterfall" ? s.labels.map((l, i) => { const v = s.series[0]?.values[i] ?? 0; const total = i === n - 1 && /total|end|net|now|today/i.test(l); const a = total ? 0 : cum; cum = total ? v : cum + v; return { a, b: total ? v : cum, v, total }; }) : [];
  const yVals = s.type === "stacked" ? [...stackTotals, 0] : s.type === "waterfall" ? wf.flatMap((x) => [x.a, x.b]) : all;
  const scatter = s.type === "scatter";
  const xNums = scatter ? s.labels.map(Number) : [];
  const [ylo, yhi, yt] = domain(yVals, !(s.type === "line" || s.type === "area" || scatter) || Math.min(...yVals) <= 0);
  const sy = (v: number) => ih - ((v - ylo) / (yhi - ylo)) * ih;
  const [xlo, xhi, xt] = scatter ? domain(xNums.filter(isFinite), false) : [0, 1, []];
  const band = iw / Math.max(1, n);
  const cx = (i: number) => (s.type === "line" || s.type === "area" ? (n <= 1 ? iw / 2 : (i / (n - 1)) * iw) : scatter ? ((xNums[i] - xlo) / (xhi - xlo)) * iw : band * i + band / 2);
  const dated = s.labels.length > 1 && isDate(s.labels[0]);
  const span = dated ? (Date.parse(s.labels[n - 1]) - Date.parse(s.labels[0])) / 864e5 : 0;
  const xTickIdx = s.type === "line" || s.type === "area" ? Array.from({ length: Math.min(6, n) }, (_, j) => Math.round((j * (n - 1)) / Math.max(1, Math.min(6, n) - 1))) : s.labels.map((_, i) => i);
  const xLab = (i: number) => (dated ? dateTick(s.labels[i], span) : s.labels[i]);
  const showEvery = !["line", "area", "scatter"].includes(s.type) && n > 14 ? Math.ceil(n / 12) : 1;
  const nodes: ReactNode[] = [];

  if (s.type === "bar" || s.type === "grouped" || s.type === "stacked" || s.type === "waterfall") {
    const ns = s.type === "grouped" ? s.series.length : 1, bw = (band * 0.68) / ns;
    s.labels.forEach((l, i) => {
      if (s.type === "stacked") {
        let base = 0;
        s.series.forEach((x, si) => { const v = Math.max(0, x.values[i] ?? 0); nodes.push(<rect key={`${i}-${si}`} x={cx(i) - band * 0.34} y={sy(base + v)} width={band * 0.68} height={Math.max(0, sy(base) - sy(base + v))} fill={PALETTE[si % PALETTE.length]} />); base += v; });
        nodes.push(<text key={`t${i}`} x={cx(i)} y={sy(stackTotals[i]) - 5} fontSize={fs} textAnchor="middle" fill={C.ink}>{fmtVal(stackTotals[i], s.unit, d)}</text>);
      } else if (s.type === "waterfall") {
        const w = wf[i], top = sy(Math.max(w.a, w.b)), bot = sy(Math.min(w.a, w.b));
        nodes.push(<rect key={i} x={cx(i) - band * 0.32} y={top} width={band * 0.64} height={Math.max(1, bot - top)} fill={w.total ? ACCENT : w.v >= 0 ? "#7f9cc7" : "#a7adb6"} />);
        nodes.push(<text key={`t${i}`} x={cx(i)} y={top - 5} fontSize={fs} textAnchor="middle" fill={C.ink}>{fmtVal(w.v, s.unit, d, !w.total && i > 0)}</text>);
      } else {
        s.series.slice(0, ns === 1 ? 1 : undefined).forEach((x, si) => {
          const v = x.values[i]; if (v == null) return;
          const x0 = cx(i) - (bw * ns) / 2 + si * bw, y0 = sy(Math.max(0, Math.min(v, yhi))), y1 = sy(Math.min(0, Math.max(v, ylo)));
          nodes.push(<rect key={`${i}-${si}`} x={x0 + bw * 0.06} y={y0} width={bw * 0.88} height={Math.max(1, y1 - y0)} fill={colorFor(l, s.type === "grouped" ? si : 0)} />);
          if (ns <= 2 && n <= 16) nodes.push(<text key={`t${i}-${si}`} x={x0 + bw / 2} y={v >= 0 ? y0 - 5 : y1 + 12} fontSize={fs * (ns > 1 ? 0.9 : 1)} textAnchor="middle" fill={C.ink} fontWeight={hl.has(l) ? 700 : 400}>{fmtVal(v, s.unit, d)}</text>);
        });
      }
    });
  } else if (scatter) {
    s.series[0]?.values.forEach((v, i) => { if (v != null && isFinite(xNums[i])) nodes.push(<circle key={i} cx={cx(i)} cy={sy(v)} r={4} fill={ACCENT} fillOpacity={0.75} />); });
  } else {
    s.series.forEach((x, si) => {
      const pts = x.values.map((v, i) => (v == null ? null : [cx(i), sy(v)] as const)).filter(Boolean) as (readonly [number, number])[];
      if (!pts.length) return;
      const col = PALETTE[si % PALETTE.length];
      const dpath = pts.map(([a, b], i) => `${i ? "L" : "M"}${a.toFixed(1)},${b.toFixed(1)}`).join("");
      if (s.type === "area" && si === 0) nodes.push(<path key={`a${si}`} d={`${dpath}L${pts.at(-1)![0]},${sy(Math.max(ylo, 0))}L${pts[0][0]},${sy(Math.max(ylo, 0))}Z`} fill={col} fillOpacity={0.14} />);
      nodes.push(<path key={`l${si}`} d={dpath} fill="none" stroke={col} strokeWidth={si === 0 ? 2.4 : 2} />);
      const last = x.values.filter((v) => v != null).at(-1) as number;
      nodes.push(<text key={`e${si}`} x={pts.at(-1)![0] + 6} y={pts.at(-1)![1] + 4} fontSize={fs} fill={col} fontWeight={600}>{fmtVal(last, s.unit, d)}</text>);
    });
  }

  return (
    <>
      <Legend items={(s.type === "grouped" || s.type === "stacked" || s.type === "line" || s.type === "area") ? s.series.map((x, i) => ({ name: x.name, color: PALETTE[i % PALETTE.length] })) : []} />
      <svg width={iwFull} height={h} style={{ display: "block", fontFamily: SELL, overflow: "visible" }}>
        <g transform={`translate(${m.l},${m.t})`}>
          {yt.map((t) => <g key={t}><line x1={0} x2={iw} y1={sy(t)} y2={sy(t)} stroke={C.grid} /><text x={-8} y={sy(t) + 3.5} fontSize={fs} textAnchor="end" fill={C.sub}>{fmtVal(t, s.unit, t % 1 ? 1 : 0)}</text></g>)}
          {ylo < 0 && <line x1={0} x2={iw} y1={sy(0)} y2={sy(0)} stroke={C.navy} />}
          <line x1={0} x2={iw} y1={ih} y2={ih} stroke={C.axis} />
          {scatter ? xt.map((t) => <text key={t} x={((t - xlo) / (xhi - xlo)) * iw} y={ih + 16 * k} fontSize={fs} textAnchor="middle" fill={C.sub}>{fmtVal(t, "", t % 1 ? 1 : 0)}</text>)
            : xTickIdx.filter((i) => i % showEvery === 0).map((i) => <text key={i} x={cx(i)} y={ih + 16 * k} fontSize={fs} textAnchor="middle" fill={C.sub}>{xLab(i)}</text>)}
          {nodes}
          {s.refLine != null && <g><line x1={0} x2={iw} y1={sy(s.refLine)} y2={sy(s.refLine)} stroke={C.ink} strokeDasharray="4 3" /><text x={iw} y={sy(s.refLine) - 5} fontSize={fs} textAnchor="end" fill={C.ink}>{s.refLabel || fmtVal(s.refLine, s.unit, d)}</text></g>}
        </g>
      </svg>
    </>
  );
}

const FreeChart = forwardRef<HTMLDivElement, { spec: FreeSpec; brand: Brand; notes?: boolean; num?: string }>(function FreeChart({ spec, brand, notes = false, num = "" }, ref) {
  const s = prepare(spec);
  return (
    <div ref={ref} style={{ width: W }}>
      <Format.Provider value={notes ? { k: 1.28, tall: 1.2 } : { k: 1, tall: 1 }}>
        <Frame num={num} title={s.title} subtitle={s.subtitle} source={s.source ? (s.source.startsWith("Source") ? s.source : `Source: ${s.source}`).replace(/\.?$/, ".") : undefined} brand={brand}>
          <Body s={s} />
        </Frame>
      </Format.Provider>
    </div>
  );
});
export default FreeChart;
