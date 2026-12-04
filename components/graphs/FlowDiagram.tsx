"use client";

import { forwardRef, useMemo } from "react";
import CrossAssetLogo from "@/components/layout/CrossAssetLogo";
import { layoutFlow, routeEdges } from "@/lib/graphs/layout";
import type { Branding, FlowSpec } from "@/lib/graphs/types";

const FONT = "var(--font-sans), 'Helvetica Neue', Arial, sans-serif";
const NAVY = "#0c1b38";

const NODE: Record<string, { bg: string; border: string; text: string; sub: string }> = {
  core:     { bg: NAVY,      border: NAVY,      text: "#ffffff", sub: "rgba(255,255,255,0.7)" },
  actor:    { bg: "#ffffff", border: "#d5dbe5", text: NAVY,      sub: "#6b7280" },
  asset:    { bg: "#ffffff", border: "#d5dbe5", text: NAVY,      sub: "#6b7280" },
  metric:   { bg: "#ffffff", border: "#d5dbe5", text: NAVY,      sub: "#6b7280" },
  risk:     { bg: "#fff6f5", border: "#efc4c0", text: "#9b2c25", sub: "#a8605b" },
  decision: { bg: "#fffaf0", border: "#ecd3a3", text: "#7a520a", sub: "#8a6a2c" },
};
const EDGE: Record<string, { stroke: string; dash?: string }> = {
  flow: { stroke: "#7c8798" }, money: { stroke: "#2f6fde" }, risk: { stroke: "#c4433b", dash: "5 4" }, control: { stroke: "#8b7bb0", dash: "2 4" },
};

function Frame({ spec, branding, children }: { spec: FlowSpec; branding: Branding; children: React.ReactNode }) {
  return (
    <div style={{ background: "#fff", fontFamily: FONT, color: NAVY, padding: "22px 24px 16px" }}>
      <div style={{ fontSize: 15.5, fontWeight: 700, lineHeight: 1.3 }}><span style={{ color: "#2f6fde" }}>Exhibit: </span>{spec.title}</div>
      {spec.subtitle && <div style={{ fontSize: 12, color: "#6b7280", marginTop: 3, marginBottom: 14 }}>{spec.subtitle}</div>}
      {children}
      {spec.takeaway && (
        <div style={{ marginTop: 14, padding: "10px 12px", background: "#f6f8fb", borderLeft: "3px solid #2f6fde", fontSize: 12.5, lineHeight: 1.5 }}>
          <b>So what: </b>{spec.takeaway}
        </div>
      )}
      {spec.source && <div style={{ fontSize: 10.5, color: "#6b7280", marginTop: 8 }}>Source: {spec.source.replace(/^Source:\s*/i, "")}</div>}
      {branding.show && (
        <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid #eceef2", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {branding.showLogo && <span style={{ display: "inline-flex", transform: "scale(0.62)", transformOrigin: "left center", width: 20 }}><CrossAssetLogo variant="mark" color="dark" /></span>}
            <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.02em" }}>{branding.tagline}</span>
          </div>
          <span style={{ fontSize: 10, color: "#6b7280", letterSpacing: "0.08em", textTransform: "uppercase" }}>
            {new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
          </span>
        </div>
      )}
    </div>
  );
}

function wrap(text: string, max: number): string[] {
  const words = text.split(/\s+/); const lines: string[] = []; let cur = "";
  for (const w of words) { if ((cur + " " + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + " " + w).trim(); }
  if (cur) lines.push(cur);
  return lines.slice(0, 2);
}

function Graph({ spec }: { spec: FlowSpec }) {
  const lay = useMemo(() => layoutFlow(spec), [spec]);
  const routes = useMemo(() => routeEdges(lay, spec.edges), [lay, spec.edges]);
  const ACCENT: Record<string, string> = { asset: "#2f6fde", metric: "#147a4f", risk: "#c4433b", decision: "#c98a12" };
  const kinds = [...new Set(spec.edges.map((e) => e.kind))];
  return (
    <>
      <svg viewBox={`-12 -12 ${lay.width + 24} ${lay.height + 24}`} style={{ width: "100%", maxWidth: Math.max(560, lay.width * 1.05), height: "auto", display: "block", margin: "0 auto" }}>
        <defs>
          <filter id="nodeShadow" x="-10%" y="-10%" width="120%" height="140%">
            <feDropShadow dx="0" dy="1" stdDeviation="1.6" floodColor="#0c1b38" floodOpacity="0.08" />
          </filter>
          {Object.entries(EDGE).map(([k, v]) => (
            <marker key={k} id={`arr-${k}`} viewBox="0 0 10 10" refX="9.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M0,1 L10,5 L0,9 z" fill={v.stroke} />
            </marker>
          ))}
        </defs>
        {lay.lanes.map((l, i) => (
          <g key={`${l.name}${i}`}>
            <rect x={l.x} y={l.y} width={l.w} height={l.h} rx={12} fill="#f5f7fa" stroke="#eceff4" />
            <text x={l.x + 14} y={l.y + 18} fontSize={9.5} fontWeight={700} fill="#94a0b4" letterSpacing="0.1em" fontFamily={FONT}>{l.name.toUpperCase()}</text>
          </g>
        ))}
        {spec.edges.map((e, i) => {
          const r = routes[i];
          if (!r) return null;
          const st = EDGE[e.kind] ?? EDGE.flow;
          return <path key={i} d={r.d} fill="none" stroke={st.stroke} strokeWidth={1.5} strokeLinejoin="round" strokeDasharray={st.dash} markerEnd={`url(#arr-${e.kind in EDGE ? e.kind : "flow"})`} />;
        })}
        {lay.nodes.map((n) => {
          const c = NODE[n.kind] ?? NODE.actor;
          const lines = wrap(n.label, 22);
          const cy = n.y + (n.sub ? 22 : n.h / 2 + 4) - (lines.length - 1) * 6;
          return (
            <g key={n.id}>
              <rect x={n.x} y={n.y} width={n.w} height={n.h} rx={n.kind === "decision" ? 16 : 9} fill={c.bg} stroke={c.border} strokeWidth={n.kind === "core" ? 0 : 1} filter="url(#nodeShadow)" />
              {ACCENT[n.kind] && <rect x={n.x} y={n.y + 8} width={3} height={n.h - 16} rx={1.5} fill={ACCENT[n.kind]} />}
              {lines.map((ln, i) => (
                <text key={i} x={n.x + n.w / 2} y={cy + i * 13} textAnchor="middle" fontSize={12} fontWeight={650} fill={c.text} fontFamily={FONT}>{ln}</text>
              ))}
              {n.sub && <text x={n.x + n.w / 2} y={n.y + n.h - 12} textAnchor="middle" fontSize={10.5} fill={c.sub} fontFamily={FONT}>{n.sub.length > 30 ? n.sub.slice(0, 29) + "…" : n.sub}</text>}
            </g>
          );
        })}
        {spec.edges.map((e, i) => {
          const l = routes[i]?.label;
          if (!l || !e.label) return null;
          const st = EDGE[e.kind] ?? EDGE.flow;
          return (
            <g key={`l${i}`}>
              <rect x={l.x - l.w / 2} y={l.y - 9} width={l.w} height={18} rx={4} fill="#fff" stroke={st.stroke} strokeOpacity={0.28} />
              <text x={l.x} y={l.y + 3.5} fontSize={10} textAnchor="middle" fill={e.kind === "flow" ? "#4b5563" : st.stroke} fontWeight={600} fontFamily={FONT}>{e.label}</text>
            </g>
          );
        })}
      </svg>
      {kinds.length > 1 && (
        <div style={{ display: "flex", gap: 16, marginTop: 8, fontSize: 10.5, color: "#6b7280" }}>
          {kinds.map((k) => (
            <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <svg width="22" height="6"><line x1="0" y1="3" x2="22" y2="3" stroke={EDGE[k]?.stroke} strokeWidth="2" strokeDasharray={EDGE[k]?.dash} /></svg>
              {{ flow: "Product / service flow", money: "Cash flow", risk: "Risk transmission", control: "Control / ownership" }[k]}
            </span>
          ))}
        </div>
      )}
    </>
  );
}

function MarketMap({ spec }: { spec: FlowSpec }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(spec.groups.length, 4)}, minmax(0, 1fr))`, gap: 12 }}>
      {spec.groups.map((g, gi) => (
        <div key={g.name} style={{ border: "1px solid #e5e7eb", borderRadius: 8, overflow: "hidden" }}>
          <div style={{ background: gi % 2 ? "#2f6fde" : NAVY, color: "#fff", fontSize: 11.5, fontWeight: 700, padding: "8px 10px", letterSpacing: "0.04em" }}>{g.name}</div>
          <div style={{ padding: 8, display: "grid", gap: 6 }}>
            {g.items.map((it) => (
              <div key={it.label} style={{ background: "#f6f8fb", borderRadius: 6, padding: "7px 9px" }}>
                <div style={{ fontSize: 12, fontWeight: 700 }}>{it.label}</div>
                {it.sub && <div style={{ fontSize: 10.5, color: "#5b6474", marginTop: 1 }}>{it.sub}</div>}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Bridge({ spec }: { spec: FlowSpec }) {
  const steps = spec.bridge;
  const bars: (FlowSpec["bridge"][number] & { lo: number; hi: number; total: boolean })[] = [];
  for (let i = 0, run = 0; i < steps.length; i++) {
    const s = steps[i];
    if (s.kind === "start") { run = s.value; bars.push({ ...s, lo: 0, hi: s.value, total: true }); }
    else if (s.kind === "subtotal" || s.kind === "end") bars.push({ ...s, lo: 0, hi: run, total: true });
    else { const lo = run; run += s.value; bars.push({ ...s, lo: Math.min(lo, run), hi: Math.max(lo, run), total: false }); }
  }
  const maxV = Math.max(...bars.map((b) => b.hi), 0), minV = Math.min(...bars.map((b) => b.lo), 0);
  const W = Math.max(560, steps.length * 92), Hh = 300, pad = 28, plotH = Hh - 70;
  const y = (v: number) => pad + ((maxV - v) / (maxV - minV || 1)) * plotH;
  const bw = (W - 40) / steps.length;
  const fmt = (v: number) => `${v < 0 ? "−" : ""}${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 1 })}`;
  return (
    <svg viewBox={`0 0 ${W} ${Hh}`} style={{ width: "100%", height: "auto" }}>
      <line x1={20} x2={W - 20} y1={y(0)} y2={y(0)} stroke="#94a3b8" />
      {bars.map((b, i) => {
        const x = 20 + i * bw + bw * 0.18, w = bw * 0.64;
        const fill = b.total ? NAVY : b.value >= 0 ? "#147a4f" : "#c4433b";
        const next = bars[i + 1];
        const level = b.total ? b.hi : (b.value >= 0 ? b.hi : b.lo);
        return (
          <g key={i}>
            <rect x={x} y={y(b.hi)} width={w} height={Math.max(1, y(b.lo) - y(b.hi))} fill={fill} rx={1.5} />
            <text x={x + w / 2} y={y(b.hi) - 6} textAnchor="middle" fontSize={11} fontWeight={700} fill={NAVY} fontFamily={FONT}>{b.total ? fmt(b.hi) : `${b.value >= 0 ? "+" : ""}${fmt(b.value)}`}</text>
            {next && <line x1={x + w} x2={x + bw} y1={y(level)} y2={y(level)} stroke="#94a3b8" strokeDasharray="3 2" />}
            {wrap(b.label, 14).map((ln, j) => (
              <text key={j} x={x + w / 2} y={Hh - 30 + j * 12} textAnchor="middle" fontSize={10.5} fill="#374151" fontFamily={FONT}>{ln}</text>
            ))}
          </g>
        );
      })}
      {spec.unit && <text x={20} y={14} fontSize={10.5} fill="#6b7280" fontFamily={FONT}>{spec.unit}</text>}
    </svg>
  );
}

const FlowDiagram = forwardRef<HTMLDivElement, { spec: FlowSpec; branding: Branding }>(function FlowDiagram({ spec, branding }, ref) {
  return (
    <div ref={ref}>
      <Frame spec={spec} branding={branding}>
        {spec.kind === "market_map" ? <MarketMap spec={spec} /> : spec.kind === "bridge" ? <Bridge spec={spec} /> : <Graph spec={spec} />}
      </Frame>
    </div>
  );
});

export default FlowDiagram;
