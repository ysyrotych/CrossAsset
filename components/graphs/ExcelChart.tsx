"use client";

import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ComposedChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis, Legend,
} from "recharts";
import type { ExcelChartSpec, ResolvedSeries } from "@/lib/graphs/types";
import { EXCEL_COLORS } from "@/lib/graphs/formatting";

interface Props {
  spec: ExcelChartSpec;
  height?: number;
}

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

function thin(data: Record<string, number | string>[], max = 200) {
  if (data.length <= max) return data;
  const step = Math.ceil(data.length / max);
  return data.filter((_, i) => i % step === 0);
}

const EXCEL_FONT = "'Calibri', 'Segoe UI', Arial, sans-serif";
const EXCEL_GRID = "#D9D9D9";
const EXCEL_AXIS = "#595959";

export default function ExcelChart({ spec, height = 320 }: Props) {
  const series = spec.resolved_series ?? [];
  const data = thin(mergeData(series));

  const baseProps = {
    data,
    margin: { top: 16, right: 24, left: 10, bottom: 10 },
    style: { background: "#ffffff" },
  };

  const gridEl = <CartesianGrid strokeDasharray="" stroke={EXCEL_GRID} vertical horizontal />;
  const xEl = (
    <XAxis
      dataKey="date"
      tick={{ fontSize: 10, fontFamily: EXCEL_FONT, fill: EXCEL_AXIS }}
      tickFormatter={(d) => d?.toString()?.slice(0, 4) ?? ""}
      axisLine={{ stroke: EXCEL_AXIS, strokeWidth: 1 }}
      tickLine={{ stroke: EXCEL_AXIS }}
    />
  );
  const yEl = (
    <YAxis
      tick={{ fontSize: 10, fontFamily: EXCEL_FONT, fill: EXCEL_AXIS }}
      axisLine={{ stroke: EXCEL_AXIS, strokeWidth: 1 }}
      tickLine={{ stroke: EXCEL_AXIS }}
    />
  );
  const tooltipEl = (
    <Tooltip
      contentStyle={{ fontFamily: EXCEL_FONT, fontSize: 11, border: `1px solid ${EXCEL_GRID}`, borderRadius: 0 }}
      cursor={{ fill: "rgba(0,0,0,0.04)" }}
    />
  );
  const legendEl = spec.show_legend ? (
    <Legend
      verticalAlign="bottom"
      wrapperStyle={{ fontFamily: EXCEL_FONT, fontSize: 10, color: EXCEL_AXIS }}
    />
  ) : null;

  function renderChart() {
    const t = spec.chart_type;

    if (t === "bar" || t === "bar_stacked") {
      return (
        <BarChart {...baseProps} height={height}>
          {gridEl}{xEl}{yEl}{tooltipEl}{legendEl}
          {series.map((s, i) => (
            <Bar
              key={s.id}
              dataKey={s.id}
              name={s.label}
              fill={EXCEL_COLORS[i % EXCEL_COLORS.length]}
              stackId={t === "bar_stacked" ? "a" : undefined}
              maxBarSize={40}
            />
          ))}
        </BarChart>
      );
    }

    if (t === "combo") {
      const leftSeries = series.filter((s) => s.axis === "left");
      const rightSeries = series.filter((s) => s.axis === "right");
      return (
        <ComposedChart {...baseProps} height={height}>
          {gridEl}{xEl}
          <YAxis yAxisId="left" tick={{ fontSize: 10, fontFamily: EXCEL_FONT, fill: EXCEL_AXIS }} axisLine={{ stroke: EXCEL_AXIS }} tickLine={{ stroke: EXCEL_AXIS }} />
          {rightSeries.length > 0 && (
            <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10, fontFamily: EXCEL_FONT, fill: EXCEL_AXIS }} axisLine={{ stroke: EXCEL_AXIS }} tickLine={{ stroke: EXCEL_AXIS }} />
          )}
          {tooltipEl}{legendEl}
          {leftSeries.map((s, i) => (
            <Bar key={s.id} dataKey={s.id} yAxisId="left" name={s.label} fill={EXCEL_COLORS[i % EXCEL_COLORS.length]} maxBarSize={40} />
          ))}
          {rightSeries.map((s, i) => (
            <Line key={s.id} dataKey={s.id} yAxisId="right" name={s.label} stroke={EXCEL_COLORS[(i + leftSeries.length) % EXCEL_COLORS.length]} dot={false} strokeWidth={2} />
          ))}
        </ComposedChart>
      );
    }

    // Default: line
    return (
      <LineChart {...baseProps} height={height}>
        {gridEl}{xEl}{yEl}{tooltipEl}{legendEl}
        {series.map((s, i) => (
          <Line
            key={s.id}
            dataKey={s.id}
            name={s.label}
            stroke={EXCEL_COLORS[i % EXCEL_COLORS.length]}
            dot={data.length < 30}
            strokeWidth={2}
          />
        ))}
      </LineChart>
    );
  }

  return (
    <div style={{ fontFamily: EXCEL_FONT, background: "#ffffff", padding: "12px 16px", border: "1px solid #ccc" }}>
      {/* Excel-style title bar */}
      <div style={{ background: "#f2f2f2", border: "1px solid #ccc", padding: "4px 8px", marginBottom: 8 }}>
        <p style={{ margin: 0, fontSize: 11, color: "#000", fontWeight: 600 }}>{spec.title}</p>
      </div>

      <ResponsiveContainer width="100%" height={height}>
        {renderChart()}
      </ResponsiveContainer>

      {/* Data table */}
      {spec.show_data_table && series.length > 0 && (
        <div style={{ marginTop: 12, overflowX: "auto" }}>
          <table style={{ borderCollapse: "collapse", fontSize: 9, fontFamily: EXCEL_FONT, width: "100%" }}>
            <thead>
              <tr>
                <th style={{ border: "1px solid #ccc", padding: "2px 6px", background: "#dce6f1", color: "#1f4e79" }}>Date</th>
                {series.map((s, i) => (
                  <th key={s.id} style={{ border: "1px solid #ccc", padding: "2px 6px", background: EXCEL_COLORS[i % EXCEL_COLORS.length], color: "#fff" }}>
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.slice(-20).map((row) => (
                <tr key={String(row.date)}>
                  <td style={{ border: "1px solid #ccc", padding: "1px 6px" }}>{String(row.date)}</td>
                  {series.map((s) => (
                    <td key={s.id} style={{ border: "1px solid #ccc", padding: "1px 6px", textAlign: "right" }}>
                      {row[s.id] !== undefined ? Number(row[s.id]).toFixed(2) : ""}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
