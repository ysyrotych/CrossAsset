"use client";

import { forwardRef } from "react";
import {
  Area, Bar, CartesianGrid, ComposedChart, LabelList, Line, ResponsiveContainer, Scatter, ScatterChart, XAxis, YAxis,
} from "recharts";
import { EXCEL, fmtValue, timeTicks } from "@/lib/graphs/styles";
import type { BuiltChart } from "@/lib/graphs/types";

// Mimics Excel 365 default chart formatting so the PNG drops straight into a model or a deck.
export type ExcelType = "line" | "column" | "stacked" | "area" | "combo" | "scatter";

interface Props {
  built: BuiltChart;
  title: string;
  type: ExcelType;
  legend: "bottom" | "right" | "none";
  dataLabels: boolean;
  axisTitles: { x: string; y: string };
  height?: number;
}

const monthYY = (t: number) => {
  const d = new Date(t);
  return `${d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })}-${String(d.getUTCFullYear()).slice(2)}`;
};

const ExcelChart = forwardRef<HTMLDivElement, Props>(function ExcelChart({ built, title, type, legend, dataLabels, axisTitles, height = 360 }, ref) {
  const hidden = new Set(built.config.series.filter((s) => s.hidden).map((s) => s.id));
  const series = built.series.filter((s) => !hidden.has(s.id) && s.points.length);
  const tick = { fontSize: 12, fill: EXCEL.text, fontFamily: EXCEL.font };
  const rows = built.rows;
  const t0 = (rows[0]?.t as number) ?? 0, t1 = (rows.at(-1)?.t as number) ?? 0;
  const spanYears = (t1 - t0) / (365.25 * 864e5);
  const { ticks } = timeTicks(t0, t1);
  const xFmt = spanYears > 6 ? (t: number) => String(new Date(t).getUTCFullYear()) : monthYY;
  const isBars = type === "column" || type === "stacked" || type === "combo";
  const hasRight = series.some((s) => s.axis === "right");
  const unitL = series.find((s) => s.axis === "left")?.unit ?? "";
  const unitR = series.find((s) => s.axis === "right")?.unit ?? "";
  const lastIdx = (id: string) => { for (let i = rows.length - 1; i >= 0; i--) if (rows[i][id] != null) return i; return -1; };

  const legendEl = legend !== "none" && (
    <div style={{ display: "flex", flexDirection: legend === "right" ? "column" : "row", justifyContent: "center", gap: legend === "right" ? 6 : 18, flexWrap: "wrap", fontSize: 12, color: EXCEL.text, fontFamily: EXCEL.font, padding: legend === "right" ? "0 0 0 12px" : "8px 0 0" }}>
      {series.map((s, i) => (
        <span key={s.id} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          {type === "line" || (type === "combo" && s.axis === "right")
            ? <svg width="24" height="8"><line x1="0" y1="4" x2="24" y2="4" stroke={EXCEL.palette[i % 8]} strokeWidth="3" /></svg>
            : <span style={{ width: 9, height: 9, background: EXCEL.palette[i % 8], display: "inline-block" }} />}
          {s.label}
        </span>
      ))}
    </div>
  );

  let chart;
  if (type === "scatter" && built.scatter) {
    chart = (
      <ScatterChart margin={{ top: 8, right: 16, left: 4, bottom: axisTitles.x ? 18 : 4 }}>
        <CartesianGrid stroke={EXCEL.grid} />
        <XAxis type="number" dataKey="x" tick={tick} axisLine={{ stroke: EXCEL.axis }} tickLine={false} domain={["auto", "auto"]}
          label={axisTitles.x ? { value: axisTitles.x, position: "insideBottom", offset: -14, style: { ...tick, fontWeight: 700 } } : undefined} />
        <YAxis type="number" dataKey="y" tick={tick} axisLine={false} tickLine={false} domain={["auto", "auto"]} width={54} />
        <Scatter data={built.scatter.points} fill={EXCEL.palette[0]} isAnimationActive={false} shape="diamond" />
      </ScatterChart>
    );
  } else {
    chart = (
      <ComposedChart data={rows} margin={{ top: 8, right: dataLabels ? 48 : 16, left: 4, bottom: axisTitles.x ? 18 : 4 }} barCategoryGap="45%">
        <CartesianGrid stroke={EXCEL.grid} vertical={false} />
        <XAxis dataKey="t" type={isBars ? "category" : "number"} scale={isBars ? "auto" : "time"} domain={isBars ? undefined : [t0, t1]} ticks={isBars ? undefined : ticks}
          tickFormatter={(t) => xFmt(Number(t))} tick={tick} axisLine={{ stroke: EXCEL.axis }} tickLine={false} interval={isBars ? "preserveStartEnd" : 0} minTickGap={isBars ? 36 : 4}
          label={axisTitles.x ? { value: axisTitles.x, position: "insideBottom", offset: -14, style: { ...tick, fontWeight: 700 } } : undefined} />
        <YAxis yAxisId="left" tick={tick} axisLine={false} tickLine={false} width={58} tickFormatter={(v) => fmtValue(v, unitL)}
          label={axisTitles.y ? { value: axisTitles.y, angle: -90, position: "insideLeft", style: { ...tick, fontWeight: 700 } } : undefined} />
        {hasRight && <YAxis yAxisId="right" orientation="right" tick={tick} axisLine={false} tickLine={false} width={58} tickFormatter={(v) => fmtValue(v, unitR)} />}
        {series.map((s, i) => {
          const c = EXCEL.palette[i % 8];
          const asBar = type === "column" || type === "stacked" || (type === "combo" && s.axis === "left");
          const yId = hasRight && s.axis === "right" ? "right" : "left";
          const li = lastIdx(s.id);
          const lbl = dataLabels ? <LabelList dataKey={s.id} content={(p) => {
            const { x, y, index, value } = p as { x?: number; y?: number; index?: number; value?: number };
            if (index !== li || x == null || y == null) return null;
            return <text x={Number(x) + 6} y={Number(y) + 4} fontSize={12} fill={EXCEL.text} fontFamily={EXCEL.font}>{fmtValue(Number(value), s.unit)}</text>;
          }} /> : null;
          if (asBar) return <Bar key={s.id} dataKey={s.id} yAxisId={yId} fill={c} stackId={type === "stacked" ? "a" : undefined} isAnimationActive={false}>{lbl}</Bar>;
          if (type === "area") return <Area key={s.id} dataKey={s.id} yAxisId={yId} type="linear" stroke={c} fill={c} fillOpacity={0.85} isAnimationActive={false} connectNulls>{lbl}</Area>;
          return <Line key={s.id} dataKey={s.id} yAxisId={yId} type="linear" stroke={c} strokeWidth={3} dot={false} isAnimationActive={false} connectNulls strokeLinecap="round">{lbl}</Line>;
        })}
      </ComposedChart>
    );
  }

  return (
    <div ref={ref} style={{ background: "#fff", border: "1px solid #D9D9D9", padding: "14px 16px 12px", fontFamily: EXCEL.font }}>
      {title && <div style={{ textAlign: "center", fontSize: 18.5, color: EXCEL.text, marginBottom: 8 }}>{title}</div>}
      <div style={{ display: "flex", alignItems: "center" }}>
        <div style={{ flex: 1, height }}><ResponsiveContainer width="100%" height="100%">{chart}</ResponsiveContainer></div>
        {legend === "right" && legendEl}
      </div>
      {legend === "bottom" && legendEl}
    </div>
  );
});

export default ExcelChart;
