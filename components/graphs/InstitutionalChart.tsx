"use client";

import { forwardRef, useMemo, useRef } from "react";
import {
  Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, LabelList, Line, ReferenceArea, ReferenceDot,
  ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis,
} from "recharts";
import CrossAssetLogo from "@/components/layout/CrossAssetLogo";
import AnalysisBody from "@/components/graphs/AnalysisBody";
import { STYLES, fmtValue, timeTicks } from "@/lib/graphs/styles";
import type { Branding, BuiltChart, ChartElement, HouseStyle, ResolvedSeries } from "@/lib/graphs/types";

export interface ExhibitProps {
  built: BuiltChart;
  headline: string;
  styleId: HouseStyle;
  exhibitNo: number;
  branding: Branding;
  height?: number;
  takeaways?: string[];   // rendered inside the exhibit only when exporting with takeaways
  takeawaysSide?: boolean; // Morgan Stanley-style "Key takeaways" panel beside the chart
  endLabelMode?: "value" | "name";  // JPM-style "Series, value" callouts at line ends
  elements?: ChartElement[];
  onMoveNote?: (id: string, x: number, y: number) => void; // present on screen only → notes draggable
}

const dayMs = 864e5;
// Round axis bounds/ticks to 1-2-2.5-5 steps; `pad` leaves room beyond the data (for bar value labels).
function niceAxis(lo: number, hi: number, fixedLo?: number | null, fixedHi?: number | null, pad = 0) {
  const span = (hi - lo) || Math.abs(hi) || 1;
  let a = fixedLo ?? (lo < 0 ? lo - span * pad : lo), b = fixedHi ?? (hi > 0 ? hi + span * pad : hi);
  if (fixedLo == null && lo >= 0 && pad) a = 0;
  if (fixedHi == null && hi <= 0 && pad) b = 0;
  const raw = (b - a) / 6, mag = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw) ?? 10 * mag;
  if (fixedLo == null) a = Math.floor(a / step) * step;
  if (fixedHi == null) b = Math.ceil(b / step) * step;
  const ticks: number[] = [];
  for (let v = Math.ceil(a / step - 1e-9) * step; v <= b + 1e-9; v += step) ticks.push(+v.toFixed(10));
  // A limit the analyst typed is always labelled; drop a round tick that would crowd it.
  if (fixedLo != null && ticks[0] !== a) { if (ticks.length && ticks[0] - a < step * 0.45) ticks.shift(); ticks.unshift(a); }
  if (fixedHi != null && ticks.at(-1) !== b) { if (ticks.length && b - ticks.at(-1)! < step * 0.45) ticks.pop(); ticks.push(b); }
  return { domain: [a, b] as [number, number], ticks };
}
const tOf = (d: string) => Date.parse(`${d}T00:00:00Z`);
// Time-based trailing mean so the window means the same thing for daily, weekly or monthly data.
function movingAvg(rows: Record<string, number | null>[], id: string, months: number) {
  const win = months * 30.44 * dayMs; const out: (number | null)[] = []; const q: { t: number; v: number }[] = []; let sum = 0, head = 0;
  for (const r of rows) {
    const v = r[id], t = r.t as number;
    if (v != null) { q.push({ t, v }); sum += v; }
    while (head < q.length && q[head].t <= t - win) { sum -= q[head].v; head++; }
    const n = q.length - head;
    out.push(v != null && n > 0 && q[head].t <= t - win * 0.9 + 31 * dayMs ? sum / n : null);
  }
  return out;
}
function trendLine(rows: Record<string, number | null>[], id: string) {
  const pts = rows.filter((r) => r[id] != null).map((r) => [(r.t as number) / dayMs, r[id] as number]);
  if (pts.length < 3) return rows.map(() => null);
  const n = pts.length, mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
  const b = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / (pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0) || 1);
  const t0 = pts[0][0], t1 = pts[n - 1][0];
  return rows.map((r) => { const x = (r.t as number) / dayMs; return x >= t0 && x <= t1 ? my + b * (x - mx) : null; });
}

const fmtDay = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

const InstitutionalChart = forwardRef<HTMLDivElement, ExhibitProps>(function InstitutionalChart(
  { built, headline, styleId, exhibitNo, branding, height = 380, takeaways, takeawaysSide, endLabelMode = "value", elements = [], onMoveNote },
  ref,
) {
  const st = STYLES[styleId];
  const cfg = built.config;
  const hidden = new Set(cfg.series.filter((s) => s.hidden).map((s) => s.id));
  const visible = built.series.filter((s) => !hidden.has(s.id) && s.points.length);
  const hasLeft = visible.some((s) => s.axis === "left");
  const hasRight = visible.some((s) => s.axis === "right");
  const invertedRight = cfg.series.some((d) => d.invert && d.axis === "right" && !d.hidden);
  const xKind = built.xKind ?? "time";
  const muted = visible.filter((s) => s.emphasis === "muted");
  const color = (s: ResolvedSeries) => {
    if (s.emphasis === "primary") return st.accent;
    if (s.emphasis === "average") return st.text;
    if (s.emphasis === "muted") return st.palette[(muted.indexOf(s) + 1) % st.palette.length];
    return st.palette[visible.indexOf(s) % st.palette.length];
  };
  const strokeW = (s: ResolvedSeries) => (s.emphasis === "primary" ? 2.8 : s.emphasis === "average" ? 2.2 : s.emphasis === "muted" ? 1.3 : visible.indexOf(s) === 0 ? 2.4 : 2);
  const dash = (s: ResolvedSeries) => (s.emphasis === "average" ? "5 3" : undefined);
  const mixed = visible.some((s) => s.derived) && visible.some((s) => !s.derived);

  const lastIdx = useMemo(() => {
    const m: Record<string, number> = {};
    for (const s of visible) for (let i = built.rows.length - 1; i >= 0; i--) if (built.rows[i][s.id] != null) { m[s.id] = i; break; }
    return m;
  }, [built.rows, visible]);

  const overlays = useMemo(() => elements.flatMap((e) => {
    if (e.kind !== "ma" && e.kind !== "trend") return [];
    const base = visible.find((v) => v.id === e.series);
    if (!base || (built.xKind ?? "time") !== "time") return [];
    return [{ key: `__${e.id}`, base, label: e.kind === "ma" ? `${base.label}: ${e.months}m moving avg` : `${base.label}: linear trend`,
      vals: e.kind === "ma" ? movingAvg(built.rows, base.id, e.months) : trendLine(built.rows, base.id) }];
  }), [elements, visible, built.rows, built.xKind]);
  const rowsX = useMemo(() => (overlays.length ? built.rows.map((r, i) => { const o = { ...r }; for (const ov of overlays) o[ov.key] = ov.vals[i]; return o; }) : built.rows), [built.rows, overlays]);
  const plotRef = useRef<HTMLDivElement>(null);

  const tMin = (built.rows[0]?.t as number) ?? 0;
  const tMax = (built.rows.at(-1)?.t as number) ?? 0;
  const MONTH_STARTS = [1, 32, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335];
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const offsetTicks = () => {
    const span = tMax - tMin, stepM = span > 900 ? 6 : span > 400 ? 3 : span > 150 ? 1 : 0.5;
    const out: number[] = [];
    for (let m = Math.ceil(tMin / 30.44 / stepM) * stepM; m * 30.44 <= tMax; m += stepM) out.push(Math.round(m * 30.44));
    return out;
  };
  const fmtOffset = (d: number) => { const m = Math.round(d / 30.44 * 2) / 2; return d === 0 || m === 0 ? "Event" : `${m > 0 ? "+" : ""}${m}m`; };
  const time = timeTicks(tMin, tMax);
  const { ticks, fmt } = xKind === "offset" ? { ticks: offsetTicks(), fmt: fmtOffset }
    : xKind === "season" ? { ticks: MONTH_STARTS, fmt: (d: number) => MONTHS[MONTH_STARTS.findIndex((x) => x === d)] ?? "" } : time;
  const fmtX = (v: number) => (xKind === "offset" ? `${v >= 0 ? "+" : ""}${v} days from event` : xKind === "season" ? new Date(Date.UTC(2001, 0, v)).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" }) : fmtDay(v));
  const unitOf = (axis: "left" | "right") => [...new Set(visible.filter((s) => s.axis === axis).map((s) => s.unit))].join(" / ");
  const leftUnit = unitOf("left"), rightUnit = unitOf("right");
  const axisTick = { fontSize: 11, fill: st.axis, fontFamily: st.font };
  const legendLabel = (s: ResolvedSeries) => `${s.label.replace(/\s*\((rhs|inverted)[^)]*\)/gi, "").replace(/,?\s*inverted\b/gi, "").trim()}${hasLeft && s.axis === "right" ? (invertedRight ? " (rhs, inverted)" : " (rhs)") : ""}`;
  const logOk = cfg.options.logScale && visible.every((s) => s.points.every((p) => p.v > 0));

  const endLabel = (s: ResolvedSeries) => function EndLabel(props: { x?: number | string; y?: number | string; index?: number; value?: unknown }) {
    if (!cfg.options.endLabels || props.index !== lastIdx[s.id] || props.x == null || props.y == null) return null;
    const x = Number(props.x) + (hasRight ? 54 : 0), y = Number(props.y);
    const short = s.label.replace(/\s*\(.*?\)\s*/g, " ").trim();
    const text = endLabelMode === "name" ? `${short.length > 22 ? short.slice(0, 21) + "…" : short}, ${fmtValue(Number(props.value), s.unit)}` : fmtValue(Number(props.value), s.unit);
    const w = text.length * 6.4 + 10;
    return (
      <g>
        <rect x={x + 6} y={y - 9} width={w} height={18} rx={2} fill={color(s)} />
        <text x={x + 11} y={y + 4} fontSize={11} fontWeight={600} fill="#fff" fontFamily={st.font}>{text}</text>
      </g>
    );
  };

  const tooltip = (
    <Tooltip
      cursor={{ stroke: st.muted, strokeDasharray: "3 3", strokeWidth: 1 }}
      content={({ active, payload, label }) => {
        if (!active || !payload?.length) return null;
        return (
          <div style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 6, padding: "8px 10px", boxShadow: "0 6px 20px rgba(12,27,56,0.12)", fontFamily: st.font, minWidth: 170 }}>
            <div style={{ fontSize: 11, color: st.muted, marginBottom: 4 }}>{fmtX(Number(label))}</div>
            {payload.filter((p) => p.value != null).map((p) => {
              const s = visible.find((v) => v.id === p.dataKey);
              if (!s) return null;
              return (
                <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: st.text, lineHeight: "18px" }}>
                  <span style={{ width: 10, height: 3, background: color(s), borderRadius: 2 }} />
                  <span style={{ flex: 1 }}>{s.label}</span>
                  <span style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtValue(Number(p.value), s.unit)}</span>
                </div>
              );
            })}
          </div>
        );
      }}
    />
  );

  const refLines: React.ReactNode[] = [];
  for (const [i, r] of (built.refLines ?? []).entries()) {
    const axisId = r.axis === "right" && hasRight ? "right" : hasLeft ? "left" : "right";
    refLines.push(<ReferenceLine key={`rl${i}`} y={r.y} yAxisId={axisId} stroke={r.strong ? st.axis : st.muted} strokeWidth={1}
      strokeDasharray={r.strong ? undefined : "3 3"} ifOverflow="extendDomain"
      label={r.label ? { value: r.label, position: "insideTopLeft", fontSize: 10, fill: st.muted, fontFamily: st.font } : undefined} />);
  }
  if (xKind === "offset") refLines.push(<ReferenceLine key="ev" x={0} yAxisId={hasLeft ? "left" : "right"} stroke={st.text} strokeWidth={1} strokeDasharray="2 3" />);
  if (xKind === "time" && cfg.transform === "rebase100") refLines.push(<ReferenceLine key="b100" y={100} yAxisId={hasLeft ? "left" : "right"} stroke={st.muted} strokeDasharray="4 3" strokeWidth={1} />);
  if (xKind === "time" && cfg.transform !== "zscore" && (["pct_from_start", "yoy", "drawdown"].includes(cfg.transform) || visible.some((s) => s.points.some((p) => p.v < 0) && s.points.some((p) => p.v > 0))))
    refLines.push(<ReferenceLine key="zero" y={0} yAxisId={hasLeft ? "left" : "right"} stroke={st.axis} strokeWidth={1} />);

  const yAx = (a: "left" | "right") => (a === "right" && hasRight ? "right" : hasLeft ? "left" : "right");
  const isTime = xKind === "time";
  const elementMarks: React.ReactNode[] = elements.flatMap((e) => {
    const lbl = (value: string, position: string) => (value ? { value, position, fontSize: 10, fill: st.text, fontFamily: st.font, fontWeight: 600, stroke: "#fff", strokeWidth: 3, paintOrder: "stroke" } : undefined);
    if (e.kind === "hline") return [<ReferenceLine key={e.id} y={e.y} yAxisId={yAx(e.axis)} stroke={st.text} strokeWidth={1} strokeDasharray="4 3" ifOverflow="extendDomain" label={lbl(e.label, "insideTopRight") as never} />];
    if (e.kind === "avg") {
      const s = visible.find((v) => v.id === e.series); if (!s) return [];
      const vals = built.rows.map((r) => r[s.id]).filter((v): v is number => v != null); if (!vals.length) return [];
      const m = vals.reduce((a, b) => a + b, 0) / vals.length;
      return [<ReferenceLine key={e.id} y={m} yAxisId={yAx(s.axis)} stroke={color(s)} strokeWidth={1} strokeDasharray="2 3" label={lbl(`${s.label.split(" (")[0]} avg: ${fmtValue(m, s.unit)}`, "insideBottomRight") as never} />];
    }
    if (!isTime) return [];
    if (e.kind === "vline") { const t = tOf(e.date); if (t < tMin || t > tMax) return [];
      return [<ReferenceLine key={e.id} x={t} yAxisId={yAx("left")} stroke={st.text} strokeWidth={1} strokeDasharray="3 3" label={lbl(e.label, "insideTopLeft") as never} />]; }
    if (e.kind === "shade") { const a = Math.max(tOf(e.from), tMin), b = Math.min(tOf(e.to), tMax); if (!(b > a)) return [];
      return [<ReferenceArea key={e.id} x1={a} x2={b} yAxisId={yAx("left")} fill={st.accent} fillOpacity={0.08} stroke="none" ifOverflow="hidden" label={lbl(e.label, "insideTop") as never} />]; }
    return [];
  });
  const notes = elements.filter((e): e is Extract<ChartElement, { kind: "note" }> => e.kind === "note");
  const dragNote = (e: React.PointerEvent, id: string) => {
    if (!onMoveNote || !plotRef.current) return;
    e.preventDefault(); e.stopPropagation();
    const box = plotRef.current.getBoundingClientRect();
    const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
    const mv = (ev: PointerEvent) => onMoveNote(id, Math.min(0.98, Math.max(0, (ev.clientX - box.left) / box.width)), Math.min(0.98, Math.max(0, (ev.clientY - box.top) / box.height)));
    const up = () => { el.removeEventListener("pointermove", mv); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", mv); el.addEventListener("pointerup", up);
  };

  function timeChart() {
    const ann = cfg.annotations.flatMap((a) => {
      const t = Date.parse(`${a.date}T00:00:00Z`);
      const row = built.rows.find((r) => r.t === t);
      const named = visible.find((v) => {
        const words = [v.label, v.code.replace("^", "")].join(" ").toLowerCase().split(/[\s/()]+/).filter((w) => w.length > 2 && !["index", "usd", "the"].includes(w));
        return row?.[v.id] != null && words.some((w) => a.label.toLowerCase().includes(w));
      });
      const s = named ?? visible.find((v) => row?.[v.id] != null);
      return row && s ? [{ t, y: row[s.id] as number, s, label: a.label }] : [];
    });
    return (
      <ComposedChart data={rowsX} margin={{ top: 18, right: cfg.options.endLabels ? (endLabelMode === "name" ? 150 : 62) : 16, left: 0, bottom: 0 }}>
        {cfg.options.gridlines && <CartesianGrid stroke={st.grid} vertical={false} />}
        {built.recessions.map((r) => (
          <ReferenceArea key={r.start} x1={Math.max(r.start, tMin)} x2={Math.min(r.end, tMax)} yAxisId={hasLeft ? "left" : "right"} fill="#94a3b8" fillOpacity={0.16} ifOverflow="hidden" />
        ))}
        <XAxis dataKey="t" type="number" scale={xKind === "time" ? "time" : "linear"} domain={[tMin, tMax]} ticks={ticks} tickFormatter={fmt}
          tick={axisTick} tickLine={false} axisLine={{ stroke: st.axis, strokeWidth: 1 }} minTickGap={8} />
        <YAxis yAxisId="left" hide={!hasLeft} orientation="left" tick={axisTick} tickLine={false} axisLine={false} width={52}
          tickFormatter={(v) => fmtValue(v, leftUnit)} scale={logOk ? "log" : "auto"}
          domain={[cfg.options.axisMin ?? "auto", cfg.options.axisMax ?? "auto"]} allowDataOverflow={cfg.options.axisMin != null || cfg.options.axisMax != null} />
        <YAxis yAxisId="right" hide={!hasRight} orientation="right" tick={axisTick} tickLine={false} axisLine={false} width={52}
          tickFormatter={(v) => fmtValue(v, rightUnit)} domain={[cfg.options.axisMinR ?? "auto", cfg.options.axisMaxR ?? "auto"]}
          allowDataOverflow={cfg.options.axisMinR != null || cfg.options.axisMaxR != null} reversed={invertedRight} />
        {built.band && <Area dataKey={(r: Record<string, number | null>) => (r.lo != null && r.hi != null ? [r.lo, r.hi] : null)} yAxisId="left"
          stroke="none" fill={st.palette[1] ?? "#94a3b8"} fillOpacity={0.14} isAnimationActive={false} name={built.band.label} />}
        {refLines}
        {elementMarks}
        {tooltip}
        {visible.map((s) => {
          const render = cfg.chartType === "bar" ? "bar" : cfg.chartType === "area" ? "area" : cfg.chartType === "combo" ? s.render : "line";
          const common = { dataKey: s.id, yAxisId: s.axis, isAnimationActive: false, name: s.label } as const;
          if (render === "bar") return <Bar key={s.id} {...common} fill={color(s)} maxBarSize={14} />;
          if (render === "area") return <Area key={s.id} {...common} type="linear" stroke={color(s)} fill={color(s)} fillOpacity={0.14} strokeWidth={2} connectNulls dot={false} label={endLabel(s)} />;
          return <Line key={s.id} {...common} type="linear" stroke={color(s)} strokeWidth={strokeW(s)} dot={false} connectNulls={xKind === "time"}
            strokeOpacity={s.emphasis === "muted" ? 0.75 : 1}
            strokeDasharray={dash(s) ?? (mixed && s.derived && !s.emphasis ? "6 3" : undefined)} label={endLabel(s)} activeDot={{ r: 3.5, strokeWidth: 0 }} />;
        })}
        {overlays.map((ov) => (
          <Line key={ov.key} dataKey={ov.key} yAxisId={ov.base.axis} type="linear" stroke={color(ov.base)} strokeWidth={1.4} strokeDasharray="5 3" dot={false} connectNulls isAnimationActive={false} activeDot={false} name={ov.label} />
        ))}
        {ann.map((a) => (
          <ReferenceDot key={a.t} x={a.t} y={a.y} yAxisId={a.s.axis} r={3.5} fill="#fff" stroke={color(a.s)} strokeWidth={2} ifOverflow="extendDomain"
            label={{ value: a.label, position: "top", fontSize: 10.5, fill: st.text, fontFamily: st.font, fontWeight: 600, offset: 9, stroke: "#fff", strokeWidth: 3, paintOrder: "stroke" }} />
        ))}
      </ComposedChart>
    );
  }

  function snapshotChart() {
    const data = built.snapshot ?? [];
    const metricUnit = cfg.snapshotMetric === "latest" ? visible[0]?.unit ?? "" : "%";
    const vals = data.map((d) => d.value);
    const ax = niceAxis(Math.min(0, ...vals), Math.max(0, ...vals), cfg.options.axisMin, cfg.options.axisMax, 0.14);
    const labelW = Math.min(220, Math.max(90, ...data.map((d) => d.label.length * 6.6 + 14)));
    return (
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 56, left: 8, bottom: 0 }} barCategoryGap="28%">
        {cfg.options.gridlines && <CartesianGrid stroke={st.grid} horizontal={false} />}
        <XAxis type="number" tick={axisTick} tickLine={false} axisLine={false} tickFormatter={(v) => fmtValue(v, metricUnit)} domain={ax.domain} ticks={ax.ticks} allowDataOverflow />
        <YAxis type="category" dataKey="label" tick={{ ...axisTick, fill: st.text }} tickLine={false} axisLine={false} width={labelW} />
        <ReferenceLine x={0} stroke={st.axis} />
        <Bar dataKey="value" isAnimationActive={false} radius={[0, 2, 2, 0]}>
          {data.map((d) => <Cell key={d.id} fill={d.value >= 0 ? st.palette[0] : st.palette[4] ?? "#c4433b"} />)}
          <LabelList dataKey="value" content={(p) => {
            const { x, y, width, height: h, value } = p as { x?: number; y?: number; width?: number; height?: number; value?: number };
            if (x == null || y == null || value == null) return null;
            const neg = Number(value) < 0, end = Number(x) + Number(width ?? 0);   // recharts gives negative widths for negative bars
            return <text x={neg ? Math.min(Number(x), end) - 5 : Math.max(Number(x), end) + 5} y={Number(y) + Number(h ?? 0) / 2 + 4} textAnchor={neg ? "end" : "start"}
              fontSize={11} fontWeight={600} fill={st.text} fontFamily={st.font}>{fmtValue(Number(value), metricUnit)}</text>;
          }} />
        </Bar>
      </BarChart>
    );
  }

  function scatterChart() {
    const sc = built.scatter;
    if (!sc) return <div />;
    const [xs, ys] = visible;
    const xsV = sc.points.map((p) => p.x);
    const x0 = Math.min(...xsV), x1 = Math.max(...xsV);
    const latest = sc.points.at(-1);
    return (
      <ScatterChart margin={{ top: 16, right: 24, left: 0, bottom: 18 }}>
        {cfg.options.gridlines && <CartesianGrid stroke={st.grid} />}
        <XAxis type="number" dataKey="x" name={xs?.label} tick={axisTick} tickLine={false} axisLine={{ stroke: st.axis }} domain={["auto", "auto"]}
          tickFormatter={(v) => fmtValue(v, xs?.unit ?? "")} label={{ value: xs?.label, position: "insideBottom", offset: -12, fontSize: 11, fill: st.muted }} />
        <YAxis type="number" dataKey="y" name={ys?.label} tick={axisTick} tickLine={false} axisLine={false} width={52} domain={["auto", "auto"]}
          tickFormatter={(v) => fmtValue(v, ys?.unit ?? "")} />
        <Scatter data={sc.points} fill={st.palette[1]} fillOpacity={0.45} isAnimationActive={false} />
        <ReferenceLine segment={[{ x: x0, y: sc.intercept + sc.slope * x0 }, { x: x1, y: sc.intercept + sc.slope * x1 }]} stroke={st.palette[0]} strokeWidth={2} />
        {latest && <ReferenceDot x={latest.x} y={latest.y} r={5} fill={st.accent} stroke="#fff" strokeWidth={1.5}
          label={{ value: `Latest (${fmtDay(latest.t)})`, position: "top", fontSize: 10.5, fill: st.text, fontWeight: 600 }} />}
      </ScatterChart>
    );
  }

  const body = cfg.chartType === "snapshot" ? snapshotChart() : cfg.chartType === "scatter" ? scatterChart() : timeChart();
  const showLegend = cfg.options.legend !== "none" && cfg.chartType !== "snapshot" && cfg.chartType !== "scatter";
  const legend = showLegend && (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", margin: cfg.options.legend === "top" ? "0 0 6px" : "8px 0 0" }}>
      {visible.map((s) => (
        <span key={s.id} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5, color: st.text }}>
          <svg width="18" height="8"><line x1="0" y1="4" x2="18" y2="4" stroke={color(s)} strokeWidth={cfg.chartType === "bar" ? 8 : Math.max(1.6, strokeW(s))}
            strokeDasharray={dash(s) ?? (mixed && s.derived && !s.emphasis ? "5 3" : undefined)} /></svg>
          {legendLabel(s)}
        </span>
      ))}
      {overlays.map((ov) => (
        <span key={ov.key} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5, color: st.text }}>
          <svg width="18" height="8"><line x1="0" y1="4" x2="18" y2="4" stroke={color(ov.base)} strokeWidth={1.5} strokeDasharray="4 2" /></svg>{ov.label}
        </span>
      ))}
      {built.band && (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5, color: st.text }}>
          <span style={{ width: 18, height: 8, background: st.palette[1] ?? "#94a3b8", opacity: 0.25 }} />{built.band.label}
        </span>
      )}
    </div>
  );
  const scatterNote = cfg.chartType === "scatter" && built.scatter
    ? `x: ${visible[0]?.label} · y: ${visible[1]?.label} · R² = ${built.scatter.r2.toFixed(2)}` : "";

  const side = !!(takeawaysSide && takeaways?.length);
  return (
    <div ref={ref} style={{ background: "#fff", fontFamily: st.font, color: st.text, padding: "22px 24px 16px", borderTop: st.topRule ? `${st.topRule}px solid ${st.accent}` : undefined }}>
      <div style={{ fontSize: 15.5, fontWeight: 700, lineHeight: 1.3, letterSpacing: "-0.005em" }}>
        {exhibitNo > 0 && <span style={{ color: st.accent }}>{st.label} {exhibitNo}: </span>}{headline}
      </div>
      <div style={{ fontSize: 12, color: st.muted, marginTop: 3, marginBottom: 12 }}>{scatterNote || built.subtitle}</div>
      <div style={side ? { display: "grid", gridTemplateColumns: "minmax(0,1fr) 250px", gap: 20, alignItems: "start" } : undefined}>
      <div style={{ minWidth: 0 }}>
      {cfg.options.legend === "top" && legend}
      {(leftUnit || rightUnit) && cfg.chartType !== "snapshot" && cfg.chartType !== "scatter" && (
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, color: st.muted, padding: "0 2px" }}>
          <span>{hasLeft ? leftUnit : ""}</span><span>{hasRight ? rightUnit : ""}</span>
        </div>
      )}
      <div ref={plotRef} style={{ position: "relative", width: "100%", height: built.analysis ? "auto" : cfg.chartType === "snapshot" ? Math.max(180, (built.snapshot?.length ?? 0) * 34 + 30) : height }}>
        {built.analysis ? <AnalysisBody a={built.analysis} st={st} height={height} options={cfg.options} /> : <ResponsiveContainer width="100%" height="100%">{body}</ResponsiveContainer>}
        {notes.map((n) => (
          <div key={n.id} onPointerDown={(e) => dragNote(e, n.id)}
            style={{ position: "absolute", left: `${n.x * 100}%`, top: `${n.y * 100}%`, maxWidth: 220, background: "rgba(255,255,255,0.94)", border: `1px solid ${st.grid}`, borderLeft: `2px solid ${st.accent}`,
              padding: "4px 7px", fontSize: 10.5, lineHeight: 1.35, color: st.text, fontFamily: st.font, cursor: onMoveNote ? "move" : undefined, userSelect: "none", touchAction: "none" }}>
            {n.text}
          </div>
        ))}
      </div>
      {cfg.options.legend === "bottom" && legend}
      {built.recessions.length > 0 && <div style={{ fontSize: 10.5, color: st.muted, marginTop: 4 }}>Shaded areas denote NBER US recessions.</div>}
      </div>
      {side && (
        <div style={{ background: "#f4f6f9", border: `1px solid ${st.grid}`, borderRadius: 10, padding: "14px 16px" }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: st.accent, textAlign: "center", marginBottom: 8 }}>Key takeaways</div>
          <ul style={{ margin: 0, paddingLeft: 16, fontSize: 11.5, lineHeight: 1.5 }}>
            {takeaways!.map((t, i) => <li key={i} style={{ marginBottom: 6 }}>{t}</li>)}
          </ul>
        </div>
      )}
      </div>
      {!side && takeaways && takeaways.length > 0 && (
        <ul style={{ margin: "12px 0 0", paddingLeft: 16, fontSize: 12, lineHeight: 1.5, color: st.text }}>
          {takeaways.map((t, i) => <li key={i} style={{ marginBottom: 3 }}>{t}</li>)}
        </ul>
      )}
      <div style={{ fontSize: 10.5, color: st.muted, marginTop: 8, lineHeight: 1.45 }}>
        {built.sourceLine}
      </div>
      {branding.show && (
        <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid #eceef2", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {branding.showLogo && <span style={{ display: "inline-flex", transform: "scale(0.62)", transformOrigin: "left center", width: 20 }}><CrossAssetLogo variant="mark" color="dark" /></span>}
            <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.02em", color: "#0c1b38" }}>{branding.tagline}</span>
          </div>
          <span style={{ fontSize: 10, color: st.muted, letterSpacing: "0.08em", textTransform: "uppercase" }}>{fmtDay(Date.now())}</span>
        </div>
      )}
    </div>
  );
});

export default InstitutionalChart;
