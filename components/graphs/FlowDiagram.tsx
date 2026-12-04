"use client";

// Logic-map exhibits drawn the way bank primers draw them: flat square boxes, hairline connectors,
// numbered flows with a key, grouping by dashed outlines, house typography. No pills, shadows or bubbles.

import { forwardRef, useMemo, useRef } from "react";
import CrossAssetLogo from "@/components/layout/CrossAssetLogo";
import { arrange, layoutFlow, nodeText, routeEdges, type Positions } from "@/lib/graphs/layout";
import { STYLES } from "@/lib/graphs/styles";
import type { Branding, FlowSpec, HouseStyle } from "@/lib/graphs/types";

export type FlowLabelMode = "numbered" | "inline";

interface Theme {
  font: string; text: string; muted: string; accent: string; core: string; label: string; topRule: number; rule: string;
}
const themeOf = (id: HouseStyle): Theme => {
  const s = STYLES[id] ?? STYLES.crossasset;
  return { font: s.font, text: s.text, muted: s.muted, accent: s.accent, core: s.palette[0], label: s.label, topRule: s.topRule, rule: "#c9cfd9" };
};

const FILL: Record<string, { bg: string; text?: string; sub?: string }> = {
  core: { bg: "core" },
  actor: { bg: "#edf0f5" },
  asset: { bg: "#e4ebf6" },
  metric: { bg: "#e5f0ea" },
  risk: { bg: "#f8e7e5", text: "#8a1f17", sub: "#8f5650" },
  decision: { bg: "#fbf1dc", text: "#6b4708", sub: "#7d6537" },
};
const EDGE: Record<string, { stroke: string; dash?: string; name: string }> = {
  money: { stroke: "#1d6b4a", name: "Cash flow" },
  flow: { stroke: "#4f5a6b", name: "Product / service flow" },
  risk: { stroke: "#b3261e", dash: "4 3", name: "Risk transmission" },
  control: { stroke: "#6b5b95", dash: "1.5 3", name: "Control / ownership" },
};

function Frame({ spec, branding, t, exhibitNo, children }: { spec: FlowSpec; branding: Branding; t: Theme; exhibitNo: number; children: React.ReactNode }) {
  return (
    <div style={{ background: "#fff", fontFamily: t.font, color: t.text, padding: "22px 26px 16px", borderTop: t.topRule ? `${t.topRule}px solid ${t.accent}` : undefined }}>
      <div style={{ fontSize: 15.5, fontWeight: 700, lineHeight: 1.3, letterSpacing: "-0.005em" }}>
        {exhibitNo > 0 && <span style={{ color: t.accent }}>{t.label} {exhibitNo}: </span>}{spec.title}
      </div>
      {spec.subtitle && <div style={{ fontSize: 12, color: t.muted, marginTop: 3 }}>{spec.subtitle}</div>}
      <div style={{ marginTop: 16 }}>{children}</div>
      {spec.takeaway && (
        <div style={{ marginTop: 14, paddingTop: 10, borderTop: `1px solid ${t.rule}`, fontSize: 12, lineHeight: 1.5 }}>
          <span style={{ fontWeight: 700 }}>Takeaway: </span>{spec.takeaway}
        </div>
      )}
      {spec.source && <div style={{ fontSize: 10.5, color: t.muted, marginTop: 8 }}>Source: {spec.source.replace(/^Source:\s*/i, "").replace(/\.$/, "")}.</div>}
      {branding.show && (
        <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid #eceef2", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {branding.showLogo && <span style={{ display: "inline-flex", transform: "scale(0.62)", transformOrigin: "left center", width: 20 }}><CrossAssetLogo variant="mark" color="dark" /></span>}
            <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.02em" }}>{branding.tagline}</span>
          </div>
          <span style={{ fontSize: 10, color: t.muted, letterSpacing: "0.08em", textTransform: "uppercase" }}>
            {new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
          </span>
        </div>
      )}
    </div>
  );
}

export type FlowSel = { type: "node"; id: string } | { type: "edge"; i: number } | { type: "lane"; key: string } | null;
export interface FlowEditor {
  positions: Positions; laneOff: Positions; labelOff: Record<number, { x: number; y: number }>;
  selected: FlowSel; onSelect: (s: FlowSel) => void;
  onDrag: (patch: { positions?: Positions; laneOff?: Positions; labelOff?: Record<number, { x: number; y: number }> }, done: boolean) => void;
  showLanes?: boolean;
}

const SNAP = 4;
const snap = (v: number) => Math.round(v / SNAP) * SNAP;

function Graph({ spec, t, mode, editor }: { spec: FlowSpec; t: Theme; mode: FlowLabelMode; editor?: FlowEditor }) {
  const base = useMemo(() => layoutFlow(spec), [spec]);
  const lay = useMemo(() => arrange(base, editor?.positions, editor?.laneOff), [base, editor?.positions, editor?.laneOff]);
  const numbered = mode === "numbered";
  const routes = useMemo(() => routeEdges(lay, spec.edges, { numbered }), [lay, spec.edges, numbered]);
  const byId = useMemo(() => new Map(spec.nodes.map((n) => [n.id, n])), [spec.nodes]);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<null | { kind: "node" | "lane" | "label"; key: string; sx: number; sy: number; scale: number; ox: number; oy: number; moved: boolean; extra?: Positions }>(null);
  const kinds = [...new Set(spec.edges.map((e) => e.kind))].filter((k) => k in EDGE);
  const numberOf = new Map<number, number>();
  spec.edges.forEach((e, i) => { if (e.label && routes[i]) numberOf.set(i, numberOf.size + 1); });
  const sel = editor?.selected;
  const showLanes = editor?.showLanes ?? true;
  const labelPos = (i: number) => {
    const l = routes[i]?.label; if (!l) return null;
    const o = editor?.labelOff[i];
    return o ? { ...l, x: l.x + o.x, y: l.y + o.y } : l;
  };

  const begin = (e: React.PointerEvent, kind: "node" | "lane" | "label", key: string, ox: number, oy: number, extra?: Positions) => {
    if (!editor || e.button !== 0) return;
    e.stopPropagation();
    const ctm = svgRef.current?.getScreenCTM();
    drag.current = { kind, key, sx: e.clientX, sy: e.clientY, scale: ctm?.a || 1, ox, oy, moved: false, extra };
    svgRef.current?.setPointerCapture(e.pointerId);
    editor.onSelect(kind === "node" ? { type: "node", id: key } : kind === "lane" ? { type: "lane", key } : { type: "edge", i: +key });
  };
  const move = (e: React.PointerEvent, done = false) => {
    const d = drag.current; if (!d || !editor) return;
    const dx = (e.clientX - d.sx) / d.scale, dy = (e.clientY - d.sy) / d.scale;
    if (!d.moved && Math.hypot(dx, dy) < 2) { if (done) drag.current = null; return; }
    d.moved = true;
    if (d.kind === "node") editor.onDrag({ positions: { ...editor.positions, [d.key]: { x: snap(d.ox + dx), y: snap(d.oy + dy) } } }, done);
    else if (d.kind === "label") editor.onDrag({ labelOff: { ...editor.labelOff, [+d.key]: { x: d.ox + dx, y: d.oy + dy } } }, done);
    else {
      const positions = { ...editor.positions };
      for (const [id, p] of Object.entries(d.extra ?? {})) positions[id] = { x: snap(p.x + dx), y: snap(p.y + dy) };
      editor.onDrag({ laneOff: { ...editor.laneOff, [d.key]: { x: snap(d.ox + dx), y: snap(d.oy + dy) } }, positions }, done);
    }
    if (done) drag.current = null;
  };
  // stored frame = displayed − shift
  const stored = (x: number, y: number) => ({ x: x - lay.shift.x, y: y - lay.shift.y });

  return (
    <>
      <svg ref={svgRef} viewBox={`-14 -14 ${lay.width + 28} ${lay.height + 28}`}
        onPointerMove={(e) => move(e)} onPointerUp={(e) => move(e, true)} onPointerCancel={(e) => move(e, true)}
        onPointerDown={() => editor?.onSelect(null)}
        style={{ width: "100%", maxWidth: Math.min(Math.max(560, lay.width * 1.05), lay.width * 1.35), height: "auto", display: "block", margin: "0 auto", touchAction: editor ? "none" : undefined, userSelect: "none" }}>
        <defs>
          {Object.entries(EDGE).map(([k, v]) => (
            <marker key={k} id={`fa-${k}`} viewBox="0 0 10 10" refX="10" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
              <path d="M0,0.5 L10,5 L0,9.5 z" fill={v.stroke} />
            </marker>
          ))}
        </defs>
        {showLanes && lay.lanes.map((l, i) => {
          const key = `${l.name}#${i}`;
          const active = sel?.type === "lane" && sel.key === key;
          return (
            <g key={key}>
              <rect x={l.x} y={l.y} width={l.w} height={l.h} fill="none" stroke={active ? t.accent : t.rule} strokeWidth={1} strokeDasharray="3 3" />
              <text x={l.x + 10} y={l.y + 16} fontSize={9} fontWeight={700} fill={active ? t.accent : t.muted} letterSpacing="0.09em" fontFamily={t.font}
                style={editor ? { cursor: "grab" } : undefined}
                onPointerDown={(e) => {
                  const o = editor?.laneOff[key] ?? { x: 0, y: 0 };
                  const extra: Positions = {};
                  for (const id of lay.members.get(key) ?? []) { const n = lay.nodes.find((x) => x.id === id); if (n) extra[id] = stored(n.x, n.y); }
                  begin(e, "lane", key, o.x, o.y, extra);
                }}>{l.name.toUpperCase()}</text>
            </g>
          );
        })}
        {spec.edges.map((e, i) => {
          const r = routes[i];
          if (!r) return null;
          const st = EDGE[e.kind] ?? EDGE.flow;
          const active = sel?.type === "edge" && sel.i === i;
          return (
            <g key={i}>
              {editor && <path d={r.d} fill="none" stroke="transparent" strokeWidth={10} style={{ cursor: "pointer" }}
                onPointerDown={(ev) => { ev.stopPropagation(); editor.onSelect({ type: "edge", i }); }} />}
              <path d={r.d} fill="none" stroke={st.stroke} strokeWidth={active ? 2.4 : 1.2} strokeLinejoin="round" strokeDasharray={st.dash} markerEnd={`url(#fa-${e.kind in EDGE ? e.kind : "flow"})`} pointerEvents="none" />
            </g>
          );
        })}
        {lay.nodes.map((n) => {
          const f = FILL[n.kind] ?? FILL.actor;
          const core = f.bg === "core";
          const txt = nodeText(n);
          const top = n.y + 11 + 11;
          const active = sel?.type === "node" && sel.id === n.id;
          return (
            <g key={n.id} style={editor ? { cursor: "move" } : undefined}
              onPointerDown={(e) => { const p = stored(n.x, n.y); begin(e, "node", n.id, p.x, p.y); }}>
              {active && <rect x={n.x - 4} y={n.y - 4} width={n.w + 8} height={n.h + 8} fill="none" stroke={t.accent} strokeWidth={1.2} strokeDasharray="4 3" />}
              <rect x={n.x} y={n.y} width={n.w} height={n.h} rx={1.5} fill={core ? t.core : f.bg} />
              {txt.label.map((ln, i) => (
                <text key={i} x={n.x + n.w / 2} y={top + i * 15} textAnchor="middle" fontSize={12} fontWeight={700} fill={core ? "#fff" : f.text ?? t.text} fontFamily={t.font}>{ln}</text>
              ))}
              {txt.sub.map((ln, i) => (
                <text key={`s${i}`} x={n.x + n.w / 2} y={top + txt.label.length * 15 + 5 + i * 13} textAnchor="middle" fontSize={10} fill={core ? "rgba(255,255,255,0.75)" : f.sub ?? t.muted} fontFamily={t.font}>{ln}</text>
              ))}
            </g>
          );
        })}
        {spec.edges.map((e, i) => {
          const l = labelPos(i);
          if (!l || !e.label) return null;
          const st = EDGE[e.kind] ?? EDGE.flow;
          const o = editor?.labelOff[i] ?? { x: 0, y: 0 };
          const grab = editor ? { style: { cursor: "grab" }, onPointerDown: (ev: React.PointerEvent) => begin(ev, "label", String(i), o.x, o.y) } : {};
          return numbered ? (
            <g key={`l${i}`} {...grab}>
              <circle cx={l.x} cy={l.y} r={8.5} fill="#fff" stroke={st.stroke} strokeWidth={sel?.type === "edge" && sel.i === i ? 2.2 : 1.2} />
              <text x={l.x} y={l.y + 3.4} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={st.stroke} fontFamily={t.font}>{numberOf.get(i)}</text>
            </g>
          ) : (
            <text key={`l${i}`} {...grab} x={l.x} y={l.y + 3.4} textAnchor="middle" fontSize={9.5} fontWeight={600} fill={st.stroke} fontFamily={t.font}
              stroke="#fff" strokeWidth={4} strokeLinejoin="round" paintOrder="stroke">{e.label}</text>
          );
        })}
      </svg>

      {numbered && numberOf.size > 0 && (
        <div style={{ marginTop: 14, display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: "5px 22px", fontSize: 11, lineHeight: 1.35 }}>
          {spec.edges.map((e, i) => {
            const k = numberOf.get(i);
            if (!k) return null;
            const st = EDGE[e.kind] ?? EDGE.flow;
            return (
              <div key={i} style={{ display: "flex", gap: 7, alignItems: "baseline" }}>
                <span style={{ flex: "none", width: 15, height: 15, borderRadius: 8, border: `1.2px solid ${st.stroke}`, color: st.stroke, fontSize: 9, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center", transform: "translateY(3px)" }}>{k}</span>
                <span><span style={{ fontWeight: 600 }}>{e.label}</span><span style={{ color: t.muted }}> · {byId.get(e.from)?.label} → {byId.get(e.to)?.label}</span></span>
              </div>
            );
          })}
        </div>
      )}
      {kinds.length > 1 && (
        <div style={{ display: "flex", gap: 18, marginTop: 10, fontSize: 10.5, color: t.muted }}>
          {kinds.map((k) => (
            <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <svg width="22" height="6"><line x1="0" y1="3" x2="22" y2="3" stroke={EDGE[k].stroke} strokeWidth="1.5" strokeDasharray={EDGE[k].dash} /></svg>
              {EDGE[k].name}
            </span>
          ))}
        </div>
      )}
    </>
  );
}

function MarketMap({ spec, t }: { spec: FlowSpec; t: Theme }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(spec.groups.length, 4)}, minmax(0, 1fr))`, gap: 14 }}>
      {spec.groups.map((g) => (
        <div key={g.name}>
          <div style={{ background: t.core, color: "#fff", fontSize: 11, fontWeight: 700, padding: "7px 9px", letterSpacing: "0.04em", textTransform: "uppercase" }}>{g.name}</div>
          <div>
            {g.items.map((it) => (
              <div key={it.label} style={{ borderBottom: `1px solid ${t.rule}`, padding: "7px 2px" }}>
                <div style={{ fontSize: 12, fontWeight: 700 }}>{it.label}</div>
                {it.sub && <div style={{ fontSize: 10.5, color: t.muted, marginTop: 1 }}>{it.sub}</div>}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Bridge({ spec, t }: { spec: FlowSpec; t: Theme }) {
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
  const wrap = (s: string) => { const w = s.split(" "); const out: string[] = []; let c = ""; for (const x of w) { if ((c + " " + x).trim().length > 14 && c) { out.push(c); c = x; } else c = (c + " " + x).trim(); } if (c) out.push(c); return out.slice(0, 2); };
  return (
    <svg viewBox={`0 0 ${W} ${Hh}`} style={{ width: "100%", height: "auto" }}>
      <line x1={20} x2={W - 20} y1={y(0)} y2={y(0)} stroke={t.muted} strokeWidth={0.8} />
      {bars.map((b, i) => {
        const x = 20 + i * bw + bw * 0.18, w = bw * 0.64;
        const fill = b.total ? t.core : b.value >= 0 ? "#1d6b4a" : "#b3261e";
        const next = bars[i + 1];
        const level = b.total ? b.hi : (b.value >= 0 ? b.hi : b.lo);
        return (
          <g key={i}>
            <rect x={x} y={y(b.hi)} width={w} height={Math.max(1, y(b.lo) - y(b.hi))} fill={fill} />
            <text x={x + w / 2} y={y(b.hi) - 6} textAnchor="middle" fontSize={11} fontWeight={700} fill={t.text} fontFamily={t.font}>{b.total ? fmt(b.hi) : `${b.value >= 0 ? "+" : ""}${fmt(b.value)}`}</text>
            {next && <line x1={x + w} x2={x + bw} y1={y(level)} y2={y(level)} stroke={t.muted} strokeWidth={0.8} strokeDasharray="2 2" />}
            {wrap(b.label).map((ln, j) => (
              <text key={j} x={x + w / 2} y={Hh - 30 + j * 12} textAnchor="middle" fontSize={10.5} fill={t.text} fontFamily={t.font}>{ln}</text>
            ))}
          </g>
        );
      })}
      {spec.unit && <text x={20} y={14} fontSize={10.5} fill={t.muted} fontFamily={t.font}>{spec.unit}</text>}
    </svg>
  );
}

export interface FlowDiagramProps { spec: FlowSpec; branding: Branding; styleId?: HouseStyle; labels?: FlowLabelMode; exhibitNo?: number; editor?: FlowEditor }

const FlowDiagram = forwardRef<HTMLDivElement, FlowDiagramProps>(function FlowDiagram({ spec, branding, styleId = "crossasset", labels = "numbered", exhibitNo = 1, editor }, ref) {
  const t = themeOf(styleId);
  return (
    <div ref={ref}>
      <Frame spec={spec} branding={branding} t={t} exhibitNo={exhibitNo}>
        {spec.kind === "market_map" ? <MarketMap spec={spec} t={t} /> : spec.kind === "bridge" ? <Bridge spec={spec} t={t} /> : <Graph spec={spec} t={t} mode={labels} editor={editor} />}
      </Frame>
    </div>
  );
});

export default FlowDiagram;
