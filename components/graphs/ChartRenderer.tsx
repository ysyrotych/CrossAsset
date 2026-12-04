"use client";

import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell,
  ComposedChart, Line, LineChart, ReferenceLine,
  ResponsiveContainer, Scatter, ScatterChart,
  Tooltip, XAxis, YAxis, Legend,
} from "recharts";
import type { ChartSpec, ResolvedSeries } from "@/lib/graphs/types";
import { getStyle, formatTick, buildCaption, CHART_TYPE_LABELS } from "@/lib/graphs/formatting";

interface Props {
  spec: ChartSpec;
  height?: number;
}

// Merge all series data by date
function mergeData(series: ResolvedSeries[]): Record<string, number | string>[] {
  const dateMap = new Map<string, Record<string, number | string>>();
  for (const s of series) {
    for (const pt of s.data) {
      if (!dateMap.has(pt.date)) dateMap.set(pt.date, { date: pt.date });
      dateMap.get(pt.date)![s.id] = pt.value;
    }
  }
  return Array.from(dateMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, row]) => row);
}

// Thin the dataset for rendering performance (max 300 points)
function thin(data: Record<string, number | string>[], max = 300): Record<string, number | string>[] {
  if (data.length <= max) return data;
  const step = Math.ceil(data.length / max);
  return data.filter((_, i) => i % step === 0);
}

// Format x-axis date labels
function formatDate(date: string): string {
  if (!date) return "";
  const d = new Date(date + "T00:00:00Z");
  return d.getFullYear().toString();
}

export default function ChartRenderer({ spec, height = 320 }: Props) {
  const style = getStyle(spec.house_style);
  const data = thin(mergeData(spec.resolved_series));
  const leftSeries = spec.resolved_series.filter((s) => s.axis === "left");
  const rightSeries = spec.resolved_series.filter((s) => s.axis === "right");
  const hasRight = rightSeries.length > 0;
  const caption = buildCaption(spec.exhibit_prefix, spec.exhibit_number, spec.final_title);

  const tickFmt = (v: number, unit: string) => formatTick(v, unit ?? "");
  const leftUnit = leftSeries[0]?.unit ?? "";
  const rightUnit = rightSeries[0]?.unit ?? "";

  const baseProps = {
    data,
    margin: { top: 16, right: hasRight ? 50 : 20, left: 10, bottom: 10 },
  };

  const gridEl = (
    <CartesianGrid strokeDasharray="3 3" stroke={style.gridColor} vertical={false} />
  );

  const xEl = (
    <XAxis
      dataKey="date"
      tick={{ fontSize: 10, fill: style.axisColor, fontFamily: style.fontFamily }}
      tickFormatter={formatDate}
      axisLine={{ stroke: style.axisColor }}
      tickLine={false}
      interval="equidistantPreserveStart"
    />
  );

  const yLeftEl = (
    <YAxis
      yAxisId="left"
      tick={{ fontSize: 10, fill: style.axisColor, fontFamily: style.fontFamily }}
      tickFormatter={(v) => tickFmt(v, leftUnit)}
      axisLine={false}
      tickLine={false}
      label={spec.proposal.y_left_label ? {
        value: spec.proposal.y_left_label,
        angle: -90,
        position: "insideLeft",
        style: { fontSize: 9, fill: style.axisColor },
        offset: 10,
      } : undefined}
    />
  );

  const yRightEl = hasRight ? (
    <YAxis
      yAxisId="right"
      orientation="right"
      tick={{ fontSize: 10, fill: style.axisColor, fontFamily: style.fontFamily }}
      tickFormatter={(v) => tickFmt(v, rightUnit)}
      axisLine={false}
      tickLine={false}
    />
  ) : null;

  const tooltipEl = (
    <Tooltip
      contentStyle={{
        background: "#fff",
        border: `1px solid ${style.gridColor}`,
        borderRadius: 4,
        fontSize: 11,
        fontFamily: style.fontFamily,
        boxShadow: "0 2px 8px rgba(0,0,0,0.08)",
      }}
      formatter={(value, name) => {
        const s = spec.resolved_series.find((r) => r.id === String(name));
        return [formatTick(Number(value ?? 0), s?.unit ?? ""), s?.label ?? String(name)];
      }}
      labelFormatter={(label) => label?.toString() ?? ""}
    />
  );

  const legendEl = (
    <Legend
      verticalAlign="bottom"
      height={28}
      wrapperStyle={{ fontSize: 10, fontFamily: style.fontFamily, color: style.axisColor }}
      formatter={(value) => {
        const s = spec.resolved_series.find((r) => r.id === value);
        return s?.label ?? value;
      }}
    />
  );

  const refLines = spec.annotations.map((ann) => (
    <ReferenceLine
      key={ann.date}
      x={ann.date}
      yAxisId="left"
      stroke={style.colors[0]}
      strokeDasharray="4 2"
      label={{
        value: ann.label,
        position: ann.position === "top" ? "top" : "bottom",
        style: { fontSize: 9, fill: style.textColor, fontFamily: style.fontFamily },
      }}
    />
  ));

  function renderSeries(s: ResolvedSeries, idx: number) {
    const color = style.colors[idx % style.colors.length];
    const type = s.chart_type_override ?? spec.proposal.chart_type;
    const yId = s.axis === "right" ? "right" : "left";
    if (type === "bar" || type === "bar_stacked") {
      return <Bar key={s.id} dataKey={s.id} yAxisId={yId} name={s.id} fill={color} radius={[2, 2, 0, 0]} maxBarSize={40} />;
    }
    if (type === "area") {
      return <Area key={s.id} dataKey={s.id} yAxisId={yId} name={s.id} stroke={color} fill={color} fillOpacity={0.12} dot={false} strokeWidth={1.5} />;
    }
    return <Line key={s.id} dataKey={s.id} yAxisId={yId} name={s.id} stroke={color} dot={false} strokeWidth={1.8} />;
  }

  function renderChart() {
    const t = spec.proposal.chart_type;

    if (t === "scatter") {
      const xs = spec.resolved_series[0];
      const ys = spec.resolved_series[1] ?? spec.resolved_series[0];
      const scatterData = xs?.data.map((pt, i) => ({ x: pt.value, y: ys?.data[i]?.value ?? 0, date: pt.date })) ?? [];
      return (
        <ScatterChart {...baseProps} height={height}>
          {gridEl}
          <XAxis dataKey="x" type="number" name={xs?.label} tick={{ fontSize: 10, fill: style.axisColor }} />
          <YAxis dataKey="y" type="number" name={ys?.label} tick={{ fontSize: 10, fill: style.axisColor }} />
          {tooltipEl}
          {legendEl}
          <Scatter name={xs?.label ?? "Data"} data={scatterData} fill={style.colors[0]} />
        </ScatterChart>
      );
    }

    if (t === "bar" || t === "bar_stacked") {
      return (
        <BarChart {...baseProps} height={height}>
          {gridEl}{xEl}{yLeftEl}{hasRight ? yRightEl : null}{tooltipEl}{legendEl}
          {spec.resolved_series.map((s, i) => {
            const color = style.colors[i % style.colors.length];
            return <Bar key={s.id} dataKey={s.id} yAxisId="left" name={s.id} fill={color} radius={[2, 2, 0, 0]} maxBarSize={40} stackId={t === "bar_stacked" ? "a" : undefined} />;
          })}
          {refLines}
        </BarChart>
      );
    }

    if (t === "area") {
      return (
        <AreaChart {...baseProps} height={height}>
          {gridEl}{xEl}{yLeftEl}{hasRight ? yRightEl : null}{tooltipEl}{legendEl}
          {spec.resolved_series.map((s, i) => {
            const color = style.colors[i % style.colors.length];
            return <Area key={s.id} dataKey={s.id} yAxisId={s.axis === "right" ? "right" : "left"} name={s.id} stroke={color} fill={color} fillOpacity={0.12} dot={false} strokeWidth={1.8} />;
          })}
          {refLines}
        </AreaChart>
      );
    }

    if (t === "combo") {
      return (
        <ComposedChart {...baseProps} height={height}>
          {gridEl}{xEl}{yLeftEl}{hasRight ? yRightEl : null}{tooltipEl}{legendEl}
          {spec.resolved_series.map((s, i) => renderSeries(s, i))}
          {refLines}
        </ComposedChart>
      );
    }

    // Default: line
    return (
      <LineChart {...baseProps} height={height}>
        {gridEl}{xEl}{yLeftEl}{hasRight ? yRightEl : null}{tooltipEl}{legendEl}
        {spec.resolved_series.map((s, i) => {
          const color = style.colors[i % style.colors.length];
          return <Line key={s.id} dataKey={s.id} yAxisId={s.axis === "right" ? "right" : "left"} name={s.id} stroke={color} dot={false} strokeWidth={1.8} />;
        })}
        {refLines}
      </LineChart>
    );
  }

  return (
    <div
      style={{
        fontFamily: style.fontFamily,
        background: style.backgroundColor,
        border: style.chartBorder ? "1px solid #e0e0e0" : undefined,
        borderRadius: 6,
        padding: "16px 16px 12px",
      }}
    >
      {/* Exhibit caption */}
      <p style={{ fontSize: style.captionSize, color: style.textColor, fontWeight: 700, marginBottom: 2, letterSpacing: 0 }}>
        {caption}
      </p>
      {spec.final_subtitle && (
        <p style={{ fontSize: 10, color: style.axisColor, marginBottom: 10 }}>{spec.final_subtitle}</p>
      )}

      {/* Chart */}
      <ResponsiveContainer width="100%" height={height}>
        {renderChart()}
      </ResponsiveContainer>

      {/* Source attribution */}
      <p style={{ fontSize: 9, color: style.sourceColor, marginTop: 6 }}>{spec.source_text}</p>

      {/* Insight */}
      {spec.insight_text && (
        <p style={{ fontSize: 11, color: style.textColor, marginTop: 10, lineHeight: 1.5, borderLeft: `2px solid ${style.colors[0]}`, paddingLeft: 8 }}>
          {spec.insight_text}
        </p>
      )}

      {/* Branding footer */}
      {spec.branding.show_footer && (
        <div style={{
          marginTop: 14,
          paddingTop: 8,
          borderTop: "1px solid #e5e7eb",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}>
          <span style={{ fontSize: 9, color: style.sourceColor }}>
            {spec.branding.tagline}
          </span>
          <span style={{ fontSize: 8, color: "#c0c0c0", textTransform: "uppercase", letterSpacing: "0.1em" }}>
            CrossAsset Research
          </span>
        </div>
      )}
    </div>
  );
}
