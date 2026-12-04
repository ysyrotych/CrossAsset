"use client";

import { forwardRef, useMemo } from "react";
import {
  Area, Bar, CartesianGrid, ComposedChart, LabelList, Line, ResponsiveContainer, Scatter, ScatterChart, XAxis, YAxis,
} from "recharts";
import { EXCEL, EXCEL_LOOKS, fmtValue, timeTicks, type ExcelLook } from "@/lib/graphs/styles";
import type { BuiltChart } from "@/lib/graphs/types";

// Mimics Excel 365 chart formatting — theme colours, Change Colors and the Chart Styles gallery —
// so the PNG drops straight into a model or a deck and matches the native chart in the .xlsx.
export type ExcelType = "line" | "line_markers" | "column" | "bar" | "stacked" | "stacked100" | "area" | "stacked_area" | "combo" | "scatter" | "heatmap";

export interface ExcelDesign { palette: string[]; font: string; look: ExcelLook }
export const DEFAULT_DESIGN: ExcelDesign = { palette: EXCEL.palette, font: EXCEL.font, look: EXCEL_LOOKS[0] };

interface Props {
  built: BuiltChart;
  title: string;
  type: ExcelType;
  legend: "bottom" | "right" | "top" | "none";
  dataLabels: boolean;
  axisTitles: { x: string; y: string };
  design?: ExcelDesign;
  height?: number;
}

const monthYY = (t: number) => {
  const d = new Date(t);
  return `${d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })}-${String(d.getUTCFullYear()).slice(2)}`;
};

// Period returns per series — the red/amber/green grid sell-side desks use for FX and index tables.
export function periodReturns(built: BuiltChart, ids: string[]) {
  const rows = built.rows;
  if (!rows.length) return { periods: [] as string[], cells: [] as (number | null)[][] };
  const span = ((rows.at(-1)!.t as number) - (rows[0].t as number)) / (365.25 * 864e5);
  const quarterly = span <= 5.5;
  const key = (t: number) => { const d = new Date(t); return quarterly ? `${Math.floor(d.getUTCMonth() / 3) + 1}Q${String(d.getUTCFullYear()).slice(2)}` : String(d.getUTCFullYear()); };
  const order: string[] = []; const lastIn = new Map<string, Record<string, number | null>>();
  for (const r of rows) { const k = key(r.t as number); if (!lastIn.has(k)) order.push(k); lastIn.set(k, r); }
  const cells = order.map((k, i) => ids.map((id) => {
    const cur = lastIn.get(k)?.[id], prev = i ? lastIn.get(order[i - 1])?.[id] : rows[0][id];
    return cur != null && prev != null && prev !== 0 ? (cur / prev - 1) * 100 : null;
  }));
  return { periods: order, cells };
}
const heat = (v: number, max: number) => {
  const f = Math.max(-1, Math.min(1, v / (max || 1)));
  const lerp = (a: number[], b: number[], t: number) => a.map((x, i) => Math.round(x + (b[i] - x) * t));
  const c = f < 0 ? lerp([255, 235, 132], [248, 105, 107], -f) : lerp([255, 235, 132], [99, 190, 123], f);
  return `rgb(${c.join(",")})`;
};

const ExcelChart = forwardRef<HTMLDivElement, Props>(function ExcelChart({ built, title, type, legend, dataLabels, axisTitles, design = DEFAULT_DESIGN, height = 360 }, ref) {
  const { palette, font, look } = design;
  const P = (i: number) => palette[i % palette.length];
  const hidden = new Set(built.config.series.filter((s) => s.hidden).map((s) => s.id));
  const series = built.series.filter((s) => !hidden.has(s.id) && s.points.length);
  const tick = { fontSize: 12, fill: look.text, fontFamily: font };
  const rows = built.rows;
  const t0 = (rows[0]?.t as number) ?? 0, t1 = (rows.at(-1)?.t as number) ?? 0;
  const spanYears = (t1 - t0) / (365.25 * 864e5);
  const { ticks } = timeTicks(t0, t1);
  const xFmt = spanYears > 6 ? (t: number) => String(new Date(t).getUTCFullYear()) : monthYY;
  const isBars = ["column", "bar", "stacked", "stacked100", "combo"].includes(type);
  const hasRight = series.some((s) => s.axis === "right") && !["stacked", "stacked100", "stacked_area", "bar"].includes(type);
  const unitL = type === "stacked100" ? "%" : series.find((s) => s.axis === "left")?.unit ?? "";
  const unitR = series.find((s) => s.axis === "right")?.unit ?? "";
  const lastIdx = (id: string) => { for (let i = rows.length - 1; i >= 0; i--) if (rows[i][id] != null) return i; return -1; };
  const labelMode = dataLabels ? (look.labels === "none" ? "last" : look.labels) : look.labels;
  const labelEvery = Math.max(1, Math.ceil(rows.length / 14));

  // 100% stacked: rescale each row to shares.
  const data = useMemo(() => {
    if (type !== "stacked100") return rows;
    return rows.map((r) => {
      const tot = series.reduce((a, s) => a + Math.abs((r[s.id] as number) ?? 0), 0);
      const o: Record<string, number | null> = { t: r.t };
      for (const s of series) o[s.id] = r[s.id] != null && tot ? (Math.abs(r[s.id] as number) / tot) * 100 : null;
      return o;
    });
  }, [rows, series, type]);

  const swatchLine = (i: number) => type === "line" || type === "line_markers" || (type === "combo" && series[i]?.axis === "right");
  const legendEl = legend !== "none" && type !== "heatmap" && (
    <div style={{ display: "flex", flexDirection: legend === "right" ? "column" : "row", justifyContent: "center", gap: legend === "right" ? 6 : 18, flexWrap: "wrap", fontSize: 12, color: look.text, fontFamily: font, padding: legend === "right" ? "0 0 0 12px" : legend === "top" ? "0 0 8px" : "8px 0 0" }}>
      {series.map((s, i) => (
        <span key={s.id} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          {swatchLine(i)
            ? <svg width="24" height="10"><line x1="0" y1="5" x2="24" y2="5" stroke={P(i)} strokeWidth={Math.min(3, look.lineW)} />{look.markers !== "none" && <circle cx="12" cy="5" r="3.2" fill={look.markers === "hollow" ? look.bg : P(i)} stroke={P(i)} strokeWidth="1.5" />}</svg>
            : <span style={{ width: 9, height: 9, background: P(i), display: "inline-block" }} />}
          {s.label}
        </span>
      ))}
    </div>
  );

  const grid = look.grid !== "none" && (
    <CartesianGrid stroke={look.gridColor} vertical={look.grid === "majorMinor"} horizontal={type !== "bar" || look.grid === "majorMinor"} strokeDasharray={look.grid === "dashed" ? "4 3" : undefined}
      fill={look.plotBg !== "transparent" ? look.plotBg : undefined} fillOpacity={1} />
  );

  let chart: React.ReactNode;
  if (type === "heatmap") {
    const ids = series.map((s) => s.id);
    const { periods, cells } = periodReturns(built, ids);
    const max = Math.max(5, ...cells.flat().filter((v): v is number => v != null).map(Math.abs));
    const fmt = (v: number) => (v < 0 ? `(${Math.abs(v).toFixed(1)}%)` : `${v.toFixed(1)}%`);
    chart = (
      <div>
        <table style={{ borderCollapse: "collapse", width: "100%", fontFamily: font, fontSize: 12.5, color: "#000" }}>
          <thead><tr>
            <th style={{ padding: "6px 10px", borderBottom: `1.5px solid ${look.text}`, textAlign: "left", color: look.text }} />
            {series.map((s) => <th key={s.id} style={{ padding: "6px 10px", borderBottom: `1.5px solid ${look.text}`, textAlign: "center", color: look.text, fontWeight: 700 }}>{s.label}</th>)}
          </tr></thead>
          <tbody>
            {periods.map((p, i) => (
              <tr key={p}>
                <td style={{ padding: "4px 10px", fontWeight: 700, color: look.text, whiteSpace: "nowrap" }}>{p}</td>
                {cells[i].map((v, j) => <td key={j} style={{ padding: "4px 10px", textAlign: "center", background: v == null ? "transparent" : heat(v, max), fontVariantNumeric: "tabular-nums", borderBottom: "1px solid #fff", borderRight: "1px solid #fff" }}>{v == null ? "" : fmt(v)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ fontSize: 11, color: look.text, opacity: 0.8, marginTop: 6 }}>Period-over-period % change ({periods[0]?.includes("Q") ? "quarterly" : "calendar year"}; first period from start of window). Green = gain, red = loss, scaled to ±{max.toFixed(0)}%.</div>
      </div>
    );
  } else if (type === "scatter" && built.scatter) {
    chart = (
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 8, right: 16, left: 4, bottom: axisTitles.x ? 18 : 4 }}>
          {grid}
          <XAxis type="number" dataKey="x" tick={tick} axisLine={{ stroke: look.axis }} tickLine={false} domain={["auto", "auto"]}
            label={axisTitles.x ? { value: axisTitles.x, position: "insideBottom", offset: -14, style: { ...tick, fontWeight: 700 } } : undefined} />
          <YAxis type="number" dataKey="y" tick={tick} axisLine={false} tickLine={false} domain={["auto", "auto"]} width={54} hide={look.hideY} />
          <Scatter data={built.scatter.points} fill={P(0)} isAnimationActive={false} shape={look.markers === "hollow" ? "circle" : "diamond"} />
        </ScatterChart>
      </ResponsiveContainer>
    );
  } else {
    const horizontal = type === "bar";
    const catAxis = horizontal
      ? <YAxis dataKey="t" type="category" tickFormatter={(t) => xFmt(Number(t))} tick={tick} axisLine={{ stroke: look.axis }} tickLine={false} width={64} interval="preserveStartEnd" minTickGap={10} />
      : <XAxis dataKey="t" type={isBars ? "category" : "number"} scale={isBars ? "auto" : "time"} domain={isBars ? undefined : [t0, t1]} ticks={isBars ? undefined : ticks}
          tickFormatter={(t) => xFmt(Number(t))} tick={tick} axisLine={{ stroke: look.axis }} tickLine={false} interval={isBars ? "preserveStartEnd" : 0} minTickGap={isBars ? 36 : 4}
          label={axisTitles.x ? { value: axisTitles.x, position: "insideBottom", offset: -14, style: { ...tick, fontWeight: 700 } } : undefined} />;
    const valAxis = horizontal
      ? <XAxis type="number" tick={tick} axisLine={false} tickLine={false} tickFormatter={(v) => fmtValue(v, unitL)} hide={look.hideY} />
      : <YAxis yAxisId="left" tick={tick} axisLine={false} tickLine={false} width={look.hideY ? 0 : 58} hide={look.hideY} tickFormatter={(v) => fmtValue(v, unitL)}
          domain={type === "stacked100" ? [0, 100] : ["auto", "auto"]}
          label={axisTitles.y && !look.hideY ? { value: axisTitles.y, angle: -90, position: "insideLeft", style: { ...tick, fontWeight: 700 } } : undefined} />;
    chart = (
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} layout={horizontal ? "vertical" : "horizontal"} margin={{ top: labelMode === "all" ? 20 : 8, right: labelMode !== "none" ? 52 : 16, left: 4, bottom: axisTitles.x ? 18 : 4 }} barCategoryGap={look.gap}>
          {grid}
          {catAxis}
          {valAxis}
          {hasRight && !horizontal && <YAxis yAxisId="right" orientation="right" tick={tick} axisLine={false} tickLine={false} width={58} hide={look.hideY} tickFormatter={(v) => fmtValue(v, unitR)} />}
          {series.map((s, i) => {
            const c = P(i);
            const asBar = isBars && (type !== "combo" || s.axis === "left");
            const yId = horizontal ? undefined : hasRight && s.axis === "right" ? "right" : "left";
            const li = lastIdx(s.id);
            const stacked = type === "stacked" || type === "stacked100" || type === "stacked_area";
            const unit = type === "stacked100" ? "%" : s.unit;
            const lbl = labelMode !== "none" ? <LabelList dataKey={s.id} content={(p) => {
              const { x, y, width, height: h, index, value } = p as { x?: number; y?: number; width?: number; height?: number; index?: number; value?: number };
              if (x == null || y == null || value == null) return null;
              const show = labelMode === "all" ? (index === li || (index ?? 0) % labelEvery === 0) : index === li;
              if (!show) return null;
              const bx = asBar ? (horizontal ? Number(x) + Number(width ?? 0) + 4 : Number(x) + Number(width ?? 0) / 2) : Number(x) + (labelMode === "all" ? 0 : 6);
              const by = asBar ? (horizontal ? Number(y) + Number(h ?? 0) / 2 + 4 : Number(y) - 5) : Number(y) + (labelMode === "all" ? -8 : 4);
              return <text x={bx} y={by} fontSize={11} fill={look.text} fontFamily={font} textAnchor={asBar && !horizontal ? "middle" : labelMode === "all" && !asBar ? "middle" : "start"}>{fmtValue(Number(value), unit)}</text>;
            }} /> : null;
            if (asBar) return <Bar key={s.id} dataKey={s.id} yAxisId={yId} fill={c} stackId={stacked ? "a" : undefined} isAnimationActive={false}>{stacked ? null : lbl}</Bar>;
            if (type === "area" || type === "stacked_area") return <Area key={s.id} dataKey={s.id} yAxisId={yId} type="linear" stroke={c} strokeWidth={look.lineW > 3 ? 2 : 1} fill={c} fillOpacity={look.areaOpacity} stackId={stacked ? "a" : undefined} isAnimationActive={false} connectNulls>{lbl}</Area>;
            const markers = type === "line_markers" ? (look.markers === "none" ? "solid" : look.markers) : look.markers;
            const dot = markers === "none" ? false : { r: 3.5, fill: markers === "hollow" ? look.bg : c, stroke: c, strokeWidth: 1.6 };
            return <Line key={s.id} dataKey={s.id} yAxisId={yId} type="linear" stroke={c} strokeWidth={look.lineW} dot={rows.length > 80 && markers !== "none" ? false : dot} isAnimationActive={false} connectNulls strokeLinecap="round">{lbl}</Line>;
          })}
        </ComposedChart>
      </ResponsiveContainer>
    );
  }

  return (
    <div ref={ref} style={{ background: look.bg, border: `1px solid ${look.border}`, borderRadius: look.radius, boxShadow: look.shadow ? "0 6px 24px rgba(0,0,0,0.10)" : undefined, padding: "14px 16px 12px", fontFamily: font }}>
      {title && <div style={{ textAlign: look.titleAlign, fontSize: look.titleSize, fontWeight: look.titleWeight, color: look.text, marginBottom: 8 }}>{title}</div>}
      {legend === "top" && legendEl}
      <div style={{ display: "flex", alignItems: "center" }}>
        <div style={{ flex: 1, height: type === "heatmap" ? "auto" : height }}>{chart}</div>
        {legend === "right" && legendEl}
      </div>
      {legend === "bottom" && legendEl}
    </div>
  );
});

export default ExcelChart;
