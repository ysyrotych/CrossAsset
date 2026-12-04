"use client";

// Renders quant-engine results in the house style: grouped bars with CI whiskers and n= under each group,
// lines with CI bands, scatters, or a ruled table — the formats strategy notes use for regime work.

import {
  Area, Bar, CartesianGrid, ComposedChart, ErrorBar, LabelList, Line, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis,
} from "recharts";
import { fmtValue, timeTicks, type Style } from "@/lib/graphs/styles";
import type { AnalysisResult, ChartOptions } from "@/lib/graphs/types";

const unitOf = (u: string) => (/^(corr|correlation|x|ratio|beta|r2|r²)$/i.test(u) ? "ratio" : u === "%" ? "%" : u);
const fmt = (v: number, u: string) => (u === "bp" ? `${v.toFixed(Math.abs(v) < 10 ? 1 : 0)}bp` : fmtValue(v, unitOf(u)));

export default function AnalysisBody({ a, st, height, options }: { a: AnalysisResult; st: Style; height: number; options: ChartOptions }) {
  const tick = { fontSize: 11, fill: st.axis, fontFamily: st.font };
  const color = (i: number) => st.palette[i % st.palette.length];
  const domain: [number | "auto", number | "auto"] = [options.axisMin ?? "auto", options.axisMax ?? "auto"];
  const clip = options.axisMin != null || options.axisMax != null;
  const legend = a.series.length > 1 && a.kind !== "table" && (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", margin: "0 0 6px" }}>
      {a.series.map((s, i) => (
        <span key={s.name} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5, color: st.text }}>
          <span style={{ width: 12, height: a.kind === "bars" ? 9 : 3, background: color(i) }} />{s.name}
        </span>
      ))}
      {a.series.some((s) => s.lo && s.hi) && <span style={{ fontSize: 11.5, color: st.muted }}>Whiskers / bands: confidence interval</span>}
    </div>
  );
  const ref = (a.refLines ?? []).map((r, i) => <ReferenceLine key={i} y={r.y} stroke={r.y === 0 ? st.axis : st.muted} strokeDasharray={r.y === 0 ? undefined : "3 3"}
    label={r.label ? { value: r.label, position: "insideTopLeft", fontSize: 10, fill: st.muted } : undefined} />);

  if (a.kind === "table" || (!a.series.length && a.table)) {
    const t = a.table!;
    return (
      <div style={{ overflowX: "auto" }}>
        <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 12, fontFamily: st.font, color: st.text }}>
          <thead><tr>{t.columns.map((c, i) => <th key={i} style={{ textAlign: i ? "right" : "left", padding: "6px 8px", borderBottom: `1.5px solid ${st.text}`, fontWeight: 700 }}>{c}</th>)}</tr></thead>
          <tbody>{t.rows.map((r, i) => (
            <tr key={i} style={{ background: i % 2 ? "#f7f8fa" : undefined }}>
              {r.map((v, j) => <td key={j} style={{ textAlign: j ? "right" : "left", padding: "5px 8px", borderBottom: `1px solid ${st.grid}`, fontVariantNumeric: "tabular-nums" }}>
                {typeof v === "number" ? (Math.abs(v) >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : +v.toFixed(3)) : v ?? "–"}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
    );
  }

  if (a.kind === "scatter") {
    return (
      <>{legend}
        <div style={{ height }}><ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 12, right: 20, left: 0, bottom: 18 }}>
            {options.gridlines && <CartesianGrid stroke={st.grid} />}
            <XAxis type="number" dataKey="x" tick={tick} tickLine={false} axisLine={{ stroke: st.axis }} domain={["auto", "auto"]}
              label={a.xLabel ? { value: a.xLabel, position: "insideBottom", offset: -12, fontSize: 11, fill: st.muted } : undefined} />
            <YAxis type="number" dataKey="y" tick={tick} tickLine={false} axisLine={false} width={54} domain={domain} allowDataOverflow={clip} tickFormatter={(v) => fmt(v, a.unit)} />
            {ref}
            {a.series.map((s, i) => (
              <Scatter key={s.name} name={s.name} data={s.values.map((y, k) => ({ x: s.x?.[k] ?? (a.x?.[k] as number), y })).filter((p) => p.x != null && p.y != null)}
                fill={color(i)} fillOpacity={0.55} isAnimationActive={false} />
            ))}
          </ScatterChart>
        </ResponsiveContainer></div>
      </>
    );
  }

  if (a.kind === "lines") {
    const xs = a.x ?? [];
    const isDate = xs.length > 0 && typeof xs[0] === "string" && !isNaN(Date.parse(String(xs[0])));
    const rows = xs.map((x, k) => {
      const r: Record<string, number | [number, number] | null> = { t: isDate ? Date.parse(`${String(x).slice(0, 10)}T00:00:00Z`) : Number(x) };
      a.series.forEach((s, i) => {
        r[`s${i}`] = s.values[k] ?? null;
        if (s.lo?.[k] != null && s.hi?.[k] != null) r[`b${i}`] = [s.lo[k]!, s.hi[k]!];
      });
      return r;
    });
    const t0 = rows[0]?.t as number, t1 = rows.at(-1)?.t as number;
    const tt = isDate ? timeTicks(t0, t1) : null;
    return (
      <>{legend}
        <div style={{ height }}><ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 12, right: 16, left: 0, bottom: a.xLabel ? 14 : 0 }}>
            {options.gridlines && <CartesianGrid stroke={st.grid} vertical={false} />}
            <XAxis dataKey="t" type="number" scale={isDate ? "time" : "linear"} domain={[t0, t1]} ticks={tt?.ticks} tickFormatter={tt ? tt.fmt : (v) => String(v)}
              tick={tick} tickLine={false} axisLine={{ stroke: st.axis }}
              label={a.xLabel && !isDate ? { value: a.xLabel, position: "insideBottom", offset: -10, fontSize: 11, fill: st.muted } : undefined} />
            <YAxis tick={tick} tickLine={false} axisLine={false} width={54} domain={domain} allowDataOverflow={clip} tickFormatter={(v) => fmt(v, a.unit)} />
            {ref}
            <Tooltip formatter={(v: unknown) => (Array.isArray(v) ? v.map((x) => fmt(Number(x), a.unit)).join(" – ") : fmt(Number(v), a.unit))}
              labelFormatter={(l) => (isDate ? new Date(Number(l)).toISOString().slice(0, 10) : String(l))} />
            {a.series.map((s, i) => s.lo && s.hi ? <Area key={`b${i}`} dataKey={`b${i}`} stroke="none" fill={color(i)} fillOpacity={0.14} isAnimationActive={false} connectNulls name={`${s.name} CI`} /> : null)}
            {a.series.map((s, i) => <Line key={`s${i}`} dataKey={`s${i}`} stroke={color(i)} strokeWidth={i === 0 ? 2.2 : 1.8} dot={false} isAnimationActive={false} connectNulls name={s.name} />)}
          </ComposedChart>
        </ResponsiveContainer></div>
      </>
    );
  }

  // Bars: one group per category, one bar per series, CI whiskers, n under the category.
  const cats = a.categories ?? a.series[0]?.values.map((_, k) => String(k + 1)) ?? [];
  const rows = cats.map((c, k) => {
    const r: Record<string, string | number | [number, number] | null> = { c };
    a.series.forEach((s, i) => {
      const v = s.values[k];
      r[`s${i}`] = v ?? null;
      if (v != null && s.lo?.[k] != null && s.hi?.[k] != null) r[`e${i}`] = [Math.max(0, v - s.lo[k]!), Math.max(0, s.hi[k]! - v)];
    });
    return r;
  });
  const nOf = (k: number) => a.series.map((s) => s.n?.[k]).filter((x): x is number => x != null);
  const CatTick = ({ x, y, payload, index }: { x?: number; y?: number; payload?: { value: string }; index?: number }) => {
    const n = nOf(index ?? 0);
    return (
      <g transform={`translate(${x},${y})`}>
        <text y={12} textAnchor="middle" fontSize={11.5} fontWeight={600} fill={st.text} fontFamily={st.font}>{payload?.value}</text>
        {n.length > 0 && <text y={26} textAnchor="middle" fontSize={10} fill={st.muted} fontFamily={st.font}>n = {n.length > 1 ? n.map((v) => v.toLocaleString("en-US")).join(" / ") : n[0].toLocaleString("en-US")}</text>}
      </g>
    );
  };
  const hasZero = a.series.some((s) => s.values.some((v) => v != null && v < 0) || s.lo?.some((v) => v != null && v < 0));
  return (
    <>{legend}
      <div style={{ height }}><ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 22, right: 16, left: 0, bottom: 14 }} barCategoryGap="28%">
          {options.gridlines && <CartesianGrid stroke={st.grid} vertical={false} />}
          <XAxis dataKey="c" type="category" tick={CatTick as never} tickLine={false} axisLine={{ stroke: st.axis }} interval={0} height={40}
            label={a.xLabel ? { value: a.xLabel, position: "insideBottom", offset: -8, fontSize: 11, fill: st.muted } : undefined} />
          <YAxis tick={tick} tickLine={false} axisLine={false} width={54} domain={domain} allowDataOverflow={clip} tickFormatter={(v) => fmt(v, a.unit)}
            label={a.yLabel ? { value: a.yLabel, angle: -90, position: "insideLeft", fontSize: 11, fill: st.muted } : undefined} />
          {hasZero && <ReferenceLine y={0} stroke={st.axis} />}
          {ref}
          <Tooltip cursor={{ fill: "rgba(12,27,56,0.04)" }} formatter={(v: unknown, name) => [Array.isArray(v) ? "" : fmt(Number(v), a.unit), String(name)]} />
          {a.series.map((s, i) => (
            <Bar key={s.name} dataKey={`s${i}`} name={s.name} fill={color(i)} isAnimationActive={false} maxBarSize={56}>
              {s.lo && s.hi && <ErrorBar dataKey={`e${i}`} width={7} strokeWidth={1.3} stroke={st.text} direction="y" />}
              {a.series.length <= 2 && <LabelList dataKey={`s${i}`} content={(p) => {
                const { x, y, width, height: h, value, index } = p as { x?: number; y?: number; width?: number; height?: number; value?: number; index?: number };
                if (x == null || y == null || value == null) return null;
                const neg = Number(value) < 0;
                const hasCi = s.lo && s.hi && s.hi[index ?? 0] != null;
                return <text x={Number(x) + Number(width ?? 0) / 2 + (hasCi ? 12 : 0)} y={neg ? Math.max(Number(y), Number(y) + Number(h ?? 0)) + 13 : Math.min(Number(y), Number(y) + Number(h ?? 0)) - 5} textAnchor={hasCi ? "start" : "middle"}
                  fontSize={10.5} fontWeight={700} fill={st.text} fontFamily={st.font}>{fmt(Number(value), a.unit)}</text>;
              }} />}
            </Bar>
          ))}
        </ComposedChart>
      </ResponsiveContainer></div>
    </>
  );
}
