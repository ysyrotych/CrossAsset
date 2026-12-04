// Deterministic layout + orthogonal routing for logic maps (the LLM only supplies structure, never coordinates).
//
// Business models use a hub layout like a sell-side primer exhibit: the company in the centre column,
// suppliers left, customers right, operations/partners on top, capital providers underneath.
// Value chains / processes use left→right swimlanes; scenario trees go top→down.
// All connectors are orthogonal (rounded elbows), avoid boxes, never sit on top of each other,
// and carry their label as a pill on the line.

import type { FlowEdge, FlowNode, FlowSpec } from "./types";

export interface Placed extends FlowNode { x: number; y: number; w: number; h: number; rank: number }
export interface Lane { name: string; x: number; y: number; w: number; h: number }
export interface Layout { nodes: Placed[]; lanes: Lane[]; width: number; height: number }

const W = 176, H_SUB = 62, H = 48, LANE_PAD = 16, LANE_LABEL = 28;

function ranks(nodes: FlowNode[], edges: FlowEdge[]): Map<string, number> {
  const out = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  const state = new Map<string, 0 | 1 | 2>();
  const keep: FlowEdge[] = [];
  const visit = (id: string) => {
    state.set(id, 1);
    for (const e of edges.filter((x) => x.from === id)) {
      const s = state.get(e.to) ?? 0;
      if (s === 1) continue;            // back edge
      keep.push(e);
      if (s === 0) visit(e.to);
    }
    state.set(id, 2);
  };
  const indeg0 = nodes.filter((n) => !edges.some((e) => e.to === n.id));
  for (const n of [...indeg0, ...nodes]) if (!state.get(n.id)) visit(n.id);
  const uniq = [...new Map(keep.map((e) => [`${e.from}>${e.to}`, e])).values()];
  for (const e of uniq) out.get(e.from)?.push(e.to);
  const indeg = new Map(nodes.map((n) => [n.id, 0]));
  for (const e of uniq) indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1);
  const r = new Map(nodes.map((n) => [n.id, 0]));
  const q = nodes.filter((n) => !indeg.get(n.id)).map((n) => n.id);
  while (q.length) {
    const id = q.shift()!;
    for (const to of out.get(id) ?? []) {
      r.set(to, Math.max(r.get(to)!, r.get(id)! + 1));
      indeg.set(to, indeg.get(to)! - 1);
      if (!indeg.get(to)) q.push(to);
    }
  }
  return r;
}

// Text wrapping shared with the renderer so boxes always fit their text (no truncation).
export function wrapText(text: string, max: number, lines = 2): string[] {
  const words = text.split(/\s+/).filter(Boolean); const out: string[] = []; let cur = "";
  for (const w of words) { if ((cur + " " + w).trim().length > max && cur) { out.push(cur); cur = w; } else cur = (cur + " " + w).trim(); }
  if (cur) out.push(cur);
  if (out.length > lines) { const keep = out.slice(0, lines); keep[lines - 1] = `${keep[lines - 1].replace(/[,;:]$/, "")}…`; return keep; }
  return out;
}
export const LABEL_CHARS = 22, SUB_CHARS = 30;
export const nodeText = (n: FlowNode) => ({ label: wrapText(n.label, LABEL_CHARS), sub: n.sub ? wrapText(n.sub, SUB_CHARS) : [] });
const hOf = (n: FlowNode) => { const t = nodeText(n); return 22 + t.label.length * 15 + (t.sub.length ? 6 + t.sub.length * 13 : 0); };
void H; void H_SUB;

export function layoutFlow(spec: FlowSpec): Layout {
  const valid = new Set(spec.nodes.map((n) => n.id));
  const spec2 = { ...spec, edges: spec.edges.filter((e) => valid.has(e.from) && valid.has(e.to) && e.from !== e.to) };
  if (spec.orientation === "TB") return treeLayout(spec2);
  const core = coreNode(spec2);
  if (core && (spec.kind === "business_model" || degree(spec2, core.id) >= Math.max(3, spec2.edges.length * 0.35))) return hubLayout(spec2, core);
  return laneLayout(spec2);
}

const degree = (spec: FlowSpec, id: string) => spec.edges.filter((e) => e.from === id || e.to === id).length;
function coreNode(spec: FlowSpec): FlowNode | undefined {
  return spec.nodes.find((n) => n.kind === "core") ?? [...spec.nodes].sort((a, b) => degree(spec, b.id) - degree(spec, a.id))[0];
}

// ── Top→down tree ────────────────────────────────────────────────────────────
function treeLayout(spec: FlowSpec): Layout {
  const { nodes, edges } = spec;
  const r = ranks(nodes, edges);
  const byRank = new Map<number, FlowNode[]>();
  nodes.forEach((n) => byRank.set(r.get(n.id)!, [...(byRank.get(r.get(n.id)!) ?? []), n]));
  const maxRank = Math.max(0, ...byRank.keys());
  const order = new Map<string, number>();
  const bary = (n: FlowNode) => {
    const parents = edges.filter((e) => e.to === n.id).map((e) => order.get(e.from)).filter((x): x is number => x != null);
    return parents.length ? parents.reduce((a, b) => a + b, 0) / parents.length : 0;
  };
  for (let k = 0; k <= maxRank; k++) {
    const row = byRank.get(k) ?? [];
    row.sort((a, b) => bary(a) - bary(b));
    row.forEach((n, i) => order.set(n.id, i));
  }
  const GX = 36, GY = 84;
  const widest = Math.max(...[...byRank.values()].map((row) => row.length));
  const width = widest * (W + GX) - GX + 32;
  const placed: Placed[] = [];
  for (let k = 0; k <= maxRank; k++) {
    const row = byRank.get(k) ?? [];
    const rowW = row.length * (W + GX) - GX;
    row.forEach((n, i) => placed.push({ ...n, rank: k, w: W, h: hOf(n), x: (width - rowW) / 2 + i * (W + GX), y: 12 + k * (H_SUB + GY) }));
  }
  return { nodes: placed, lanes: [], width, height: 24 + (maxRank + 1) * (H_SUB + GY) - GY };
}

// ── Hub (business model) ─────────────────────────────────────────────────────
type Region = "left" | "right" | "top" | "bottom" | "center";
const REGION_RX: [Region, RegExp][] = [
  ["right", /custom|client|consumer|demand|end.?market|user|buyer|retail|distribut|channel|patient|advertis/i],
  ["left", /supplier|supply|input|vendor|raw|upstream|cost|manufactur|component|commodit/i],
  ["bottom", /financ|capital|investor|shareholder|lender|debt|equity|owner|fund/i],
  ["top", /operat|product|partner|regulat|technolog|platform|infra|r&d|brand|government/i],
];

// Boxes added by hand (or from a model that skipped lanes) get a group from what they are.
const REGION_LANE: Record<Region, string> = { right: "Customers", left: "Suppliers", bottom: "Capital providers", top: "Operations", center: "Company" };
function inferLane(n: FlowNode, core: FlowNode, spec: FlowSpec): string {
  if (n.id === core.id) return core.lane?.trim() || "Company";
  const text = `${n.label} ${n.sub ?? ""}`;
  const hit = REGION_RX.find(([, rx]) => rx.test(text));
  if (hit) return spec.nodes.find((x) => x.lane && REGION_RX.find(([r]) => r === hit[0])![1].test(x.lane))?.lane ?? REGION_LANE[hit[0]];
  // Otherwise by direction of cash: pays the company → customer; is paid by it → supplier.
  if (spec.edges.some((e) => e.from === n.id && e.to === core.id && e.kind === "money")) return "Customers";
  if (spec.edges.some((e) => e.from === core.id && e.to === n.id && e.kind === "money")) return "Suppliers";
  return "Partners";
}

function hubLayout(spec: FlowSpec, core: FlowNode): Layout {
  const laneOf = (n: FlowNode) => n.lane?.trim() || inferLane(n, core, spec);
  const laneNames = [...new Set(spec.nodes.map(laneOf))];
  const coreLane = laneOf(core);
  const region = new Map<string, Region>([[coreLane, "center"]]);
  const count: Record<Region, number> = { left: 0, right: 0, top: 0, bottom: 0, center: 0 };
  const size = (l: string) => spec.nodes.filter((n) => laneOf(n) === l).length;
  for (const l of laneNames) if (l !== coreLane) {
    const hit = REGION_RX.find(([reg, rx]) => rx.test(l) && count[reg] === 0) ?? REGION_RX.find(([, rx]) => rx.test(l));
    if (hit) { region.set(l, hit[0]); count[hit[0]] += size(l); }
  }
  for (const l of laneNames) if (!region.has(l)) {
    const reg = (["right", "left", "bottom", "top"] as Region[]).sort((a, b) => count[a] - count[b])[0];
    region.set(l, reg); count[reg] += size(l);
  }
  const lanesIn = (reg: Region) => laneNames.filter((l) => region.get(l) === reg);
  const nodesIn = (l: string) => spec.nodes.filter((n) => laneOf(n) === l);
  const regionOfNode = new Map(spec.nodes.map((n) => [n.id, region.get(laneOf(n))!]));
  const nbrs = (id: string) => spec.edges.flatMap((e) => (e.from === id ? [e.to] : e.to === id ? [e.from] : []));

  // Centre column: core in the middle; nodes tied to the top region above it, to the bottom region below it.
  const centre = nodesIn(coreLane).filter((n) => n.id !== core.id);
  const pull = (n: FlowNode) => nbrs(n.id).reduce((s, m) => s + (regionOfNode.get(m) === "top" ? -1 : regionOfNode.get(m) === "bottom" ? 1 : 0), 0);
  centre.sort((a, b) => pull(a) - pull(b));
  const above = centre.filter((n) => pull(n) < 0), below = centre.filter((n) => pull(n) > 0);
  for (const n of centre.filter((m) => pull(m) === 0)) (above.length <= below.length ? above : below).push(n);
  const centreOrder = [...above, core, ...below];

  const GAP_X = 150, GAP_Y = 86, STACK = 22, CSTACK = 78, ROWGAP = 40;
  const colW = W + LANE_PAD * 2;
  const linked = (a: FlowNode, b: FlowNode) => spec.edges.some((e) => (e.from === a.id && e.to === b.id) || (e.from === b.id && e.to === a.id));
  const gapAfter = (ns: FlowNode[], i: number, gap: number) => (i < ns.length - 1 && linked(ns[i], ns[i + 1]) ? CSTACK : gap);
  const stackH = (ns: FlowNode[], gap = STACK) => ns.reduce((s, n, i) => s + hOf(n) + (i < ns.length - 1 ? gapAfter(ns, i, gap) : 0), 0);
  const vRegionH = (reg: Region) => {
    const ls = reg === "center" ? [coreLane] : lanesIn(reg);
    return ls.reduce((s, l) => s + LANE_LABEL + LANE_PAD + (reg === "center" ? stackH(centreOrder, CSTACK) : stackH(nodesIn(l))), 0) + Math.max(0, ls.length - 1) * 18;
  };
  const midH = Math.max(vRegionH("left"), vRegionH("center"), vRegionH("right"));
  const hasL = lanesIn("left").length > 0, hasR = lanesIn("right").length > 0;
  const cols: Region[] = [...(hasL ? ["left" as Region] : []), "center", ...(hasR ? ["right" as Region] : [])];
  const midW = cols.length * colW + (cols.length - 1) * GAP_X;
  const rowGapAfter = (ns: FlowNode[], i: number) => (i < ns.length - 1 && linked(ns[i], ns[i + 1]) ? 120 : ROWGAP);
  const rowSpan = (ns: FlowNode[]) => ns.reduce((s, _n, i) => s + W + (i < ns.length - 1 ? rowGapAfter(ns, i) : 0), 0);
  const rowW = (reg: Region) => lanesIn(reg).reduce((s, l) => s + LANE_PAD * 2 + rowSpan(nodesIn(l)), 0) + Math.max(0, lanesIn(reg).length - 1) * 24;
  const width = Math.max(midW, rowW("top"), rowW("bottom"));
  const rowH = (reg: Region) => (lanesIn(reg).length ? LANE_LABEL + LANE_PAD + Math.max(...lanesIn(reg).flatMap((l) => nodesIn(l).map(hOf))) : 0);
  const topH = rowH("top"), botH = rowH("bottom");

  const placed: Placed[] = [];
  const lanes: Lane[] = [];
  const pos = new Map<string, Placed>();
  const put = (n: FlowNode, x: number, y: number, rank: number) => { const p = { ...n, x, y, w: W, h: hOf(n), rank }; placed.push(p); pos.set(n.id, p); };

  const midY = topH ? topH + GAP_Y : 0;
  const colX = (reg: Region) => (width - midW) / 2 + cols.indexOf(reg) * (colW + GAP_X);
  // centre
  {
    const x = colX("center"), h = vRegionH("center"), y0 = midY + (midH - h) / 2;
    lanes.push({ name: coreLane, x, y: y0, w: colW, h });
    let y = y0 + LANE_LABEL;
    centreOrder.forEach((n) => { put(n, x + LANE_PAD, y, 1); y += hOf(n) + CSTACK; });
  }
  const meanY = (n: FlowNode) => { const ys = nbrs(n.id).map((m) => pos.get(m)).filter(Boolean).map((p) => p!.y + p!.h / 2); return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : midY + midH / 2; };
  const meanX = (n: FlowNode) => { const xs = nbrs(n.id).map((m) => pos.get(m)).filter(Boolean).map((p) => p!.x + p!.w / 2); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : width / 2; };
  for (const reg of ["left", "right"] as Region[]) {
    if (!lanesIn(reg).length) continue;
    const x = colX(reg), h = vRegionH(reg);
    let y = midY + (midH - h) / 2;
    for (const l of lanesIn(reg)) {
      const ns = nodesIn(l).sort((a, b) => meanY(a) - meanY(b));
      const lh = LANE_LABEL + LANE_PAD + stackH(ns);
      lanes.push({ name: l, x, y, w: colW, h: lh });
      let yy = y + LANE_LABEL;
      ns.forEach((n, i) => { put(n, x + LANE_PAD, yy, reg === "left" ? 0 : 2); yy += hOf(n) + gapAfter(ns, i, STACK); });
      y += lh + 18;
    }
  }
  for (const reg of ["top", "bottom"] as Region[]) {
    if (!lanesIn(reg).length) continue;
    const y = reg === "top" ? 0 : midY + midH + GAP_Y;
    const rh = rowH(reg);
    let x = (width - rowW(reg)) / 2;
    const ls = [...lanesIn(reg)].sort((a, b) => nodesIn(a).reduce((s, n) => s + meanX(n), 0) / nodesIn(a).length - nodesIn(b).reduce((s, n) => s + meanX(n), 0) / nodesIn(b).length);
    for (const l of ls) {
      const ns = nodesIn(l).sort((a, b) => meanX(a) - meanX(b));
      const lw = LANE_PAD * 2 + rowSpan(ns);
      lanes.push({ name: l, x, y, w: lw, h: rh });
      let xx = x + LANE_PAD;
      ns.forEach((n, i) => { put(n, xx, y + LANE_LABEL, reg === "top" ? -1 : 3); xx += W + rowGapAfter(ns, i); });
      x += lw + 24;
    }
  }
  const height = midY + midH + (botH ? GAP_Y + botH : 0);
  return { nodes: placed, lanes, width, height };
}

// ── Left→right swimlanes (value chains, processes) ───────────────────────────
function laneLayout(spec: FlowSpec): Layout {
  const { nodes, edges } = spec;
  const r = ranks(nodes, edges);
  const COL_GAP = 120, ROW_GAP = 18;
  const laneNames = [...new Set(nodes.map((n) => n.lane || "Main"))];
  const maxRank = Math.max(0, ...r.values());
  const laneNodes = laneNames.map((name) => nodes.filter((n) => (n.lane || "Main") === name).sort((x, y) => r.get(x.id)! - r.get(y.id)!));
  const cols = Math.max(2, Math.min(5, Math.max(maxRank + 1, ...laneNodes.map((l) => l.length))));
  const colOf = new Map<string, number>();
  for (const list of laneNodes) {
    let prev = -1;
    list.forEach((n, i) => {
      const want = Math.round((r.get(n.id)! / (maxRank || 1)) * (cols - 1));
      const room = cols - (list.length - i);
      const c = Math.max(prev + 1, Math.min(want, room));
      colOf.set(n.id, Math.min(c, cols - 1)); prev = c;
    });
  }
  const lanes: Lane[] = [];
  const placed: Placed[] = [];
  const width = 32 + cols * (W + COL_GAP) - COL_GAP;
  let y = 0;
  laneNames.forEach((name, li) => {
    let laneH = 0;
    const stack = new Map<number, number>();
    for (const n of laneNodes[li]) {
      const c = colOf.get(n.id)!;
      const yy = stack.get(c) ?? 0;
      placed.push({ ...n, rank: c, w: W, h: hOf(n), x: 16 + c * (W + COL_GAP), y: y + LANE_LABEL + yy });
      stack.set(c, yy + hOf(n) + ROW_GAP);
      laneH = Math.max(laneH, yy + hOf(n));
    }
    lanes.push({ name, x: 0, y, w: width, h: laneH + LANE_LABEL + LANE_PAD });
    y += laneH + LANE_LABEL + LANE_PAD + 36;
  });
  return { nodes: placed, lanes: laneNames.length > 1 ? lanes : [], width, height: y - 36 };
}

// ── Orthogonal router ────────────────────────────────────────────────────────
type P = [number, number];
type Side = "l" | "r" | "t" | "b";
interface Rect { x: number; y: number; w: number; h: number }
export interface Routed { d: string; pts: P[]; label?: { x: number; y: number; w: number } }

interface Plan { kind: "hvh" | "vhv" | "hv" | "vh" | "vside" | "sidev" | "loop"; s0: Side; s1: Side; off: number }

const anchor = (n: Placed, s: Side, f = 0.5): P =>
  s === "l" ? [n.x, n.y + n.h * f] : s === "r" ? [n.x + n.w, n.y + n.h * f] : s === "t" ? [n.x + n.w * f, n.y] : [n.x + n.w * f, n.y + n.h];

function pointsFor(a: Placed, b: Placed, p: Plan, fa = 0.5, fb = 0.5): P[] {
  const p0 = anchor(a, p.s0, fa), p3 = anchor(b, p.s1, fb);
  if (p.kind === "hvh") {
    if (Math.abs(p0[1] - p3[1]) < 1.5) return [p0, [p3[0], p0[1]]];
    const mx = (p0[0] + p3[0]) / 2 + p.off;
    return [p0, [mx, p0[1]], [mx, p3[1]], p3];
  }
  if (p.kind === "vhv") {
    if (Math.abs(p0[0] - p3[0]) < 1.5) return [p0, [p0[0], p3[1]]];
    const my = (p0[1] + p3[1]) / 2 + p.off;
    return [p0, [p0[0], my], [p3[0], my], p3];
  }
  if (p.kind === "hv") return [p0, [p3[0], p0[1]], p3];
  if (p.kind === "loop") { // over (t) or under (b) both boxes
    const y = p.s0 === "b" ? Math.max(a.y + a.h, b.y + b.h) + 22 + p.off : Math.min(a.y, b.y) - 22 - p.off;
    return [p0, [p0[0], y], [p3[0], y], p3];
  }
  if (p.kind === "vside") { // leave a vertically, run down a side channel, enter b from the side
    const my = p0[1] + (p.s0 === "b" ? 24 : -24), cx = p.s1 === "l" ? b.x - 26 - p.off : b.x + b.w + 26 + p.off;
    return [p0, [p0[0], my], [cx, my], [cx, p3[1]], p3];
  }
  if (p.kind === "sidev") { // leave a from the side, run along a channel, enter b vertically
    const my = p3[1] + (p.s1 === "t" ? -24 : 24), cx = p.s0 === "l" ? a.x - 26 - p.off : a.x + a.w + 26 + p.off;
    return [p0, [cx, p0[1]], [cx, my], [p3[0], my], p3];
  }
  return [p0, [p0[0], p3[1]], p3];
}

function plansFor(a: Placed, b: Placed): Plan[] {
  const out: Plan[] = [];
  const offs = [0, -16, 16, -32, 32, -52, 52];
  const hSep = b.x >= a.x + a.w + 8 || b.x + b.w <= a.x - 8;
  const vSep = b.y >= a.y + a.h + 8 || b.y + b.h <= a.y - 8;
  const right = b.x + b.w / 2 > a.x + a.w / 2, down = b.y + b.h / 2 > a.y + a.h / 2;
  if (hSep) for (const off of offs) out.push({ kind: "hvh", s0: right ? "r" : "l", s1: right ? "l" : "r", off });
  if (vSep) for (const off of offs) out.push({ kind: "vhv", s0: down ? "b" : "t", s1: down ? "t" : "b", off });
  if (hSep && vSep) {
    out.push({ kind: "hv", s0: right ? "r" : "l", s1: down ? "t" : "b", off: 0 });
    out.push({ kind: "vh", s0: down ? "b" : "t", s1: right ? "l" : "r", off: 0 });
  }
  if (!vSep) for (const off of [0, 14, 28]) for (const s of ["b", "t"] as Side[]) out.push({ kind: "loop", s0: s, s1: s, off });
  if (vSep) for (const off of [0, 14, 28]) for (const s1 of ["l", "r"] as Side[]) {
    out.push({ kind: "vside", s0: down ? "b" : "t", s1, off });
    out.push({ kind: "sidev", s0: s1, s1: down ? "t" : "b", off });
  }
  if (!hSep && !vSep) out.push({ kind: "hvh", s0: "r", s1: "r", off: 40 }); // overlapping boxes: loop out to the right
  if (!out.length) out.push({ kind: "hvh", s0: right ? "r" : "l", s1: right ? "l" : "r", off: 0 });
  return out;
}

const segHitsRect = (p: P, q: P, r: Rect) => {
  const x0 = Math.min(p[0], q[0]), x1 = Math.max(p[0], q[0]), y0 = Math.min(p[1], q[1]), y1 = Math.max(p[1], q[1]);
  return x1 > r.x && x0 < r.x + r.w && y1 > r.y && y0 < r.y + r.h;
};
const collinearOverlap = (p: P, q: P, u: P, v: P) => {
  const ph = Math.abs(p[1] - q[1]) < 0.5, uh = Math.abs(u[1] - v[1]) < 0.5;
  if (ph && uh && Math.abs(p[1] - u[1]) < 7) return Math.max(0, Math.min(Math.max(p[0], q[0]), Math.max(u[0], v[0])) - Math.max(Math.min(p[0], q[0]), Math.min(u[0], v[0])));
  const pv = Math.abs(p[0] - q[0]) < 0.5, uv = Math.abs(u[0] - v[0]) < 0.5;
  if (pv && uv && Math.abs(p[0] - u[0]) < 7) return Math.max(0, Math.min(Math.max(p[1], q[1]), Math.max(u[1], v[1])) - Math.max(Math.min(p[1], q[1]), Math.min(u[1], v[1])));
  return 0;
};
const crosses = (p: P, q: P, u: P, v: P) => {
  const ph = Math.abs(p[1] - q[1]) < 0.5, uh = Math.abs(u[1] - v[1]) < 0.5;
  if (ph === uh) return false;
  const [h0, h1, v0, v1] = ph ? [p, q, u, v] : [u, v, p, q];
  const x = v0[0], y = h0[1];
  return x > Math.min(h0[0], h1[0]) + 2 && x < Math.max(h0[0], h1[0]) - 2 && y > Math.min(v0[1], v1[1]) + 2 && y < Math.max(v0[1], v1[1]) - 2;
};

function rounded(pts: P[], r = 10): string {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    const p1: P = [b[0] - ((b[0] - a[0]) / (l1 || 1)) * rr, b[1] - ((b[1] - a[1]) / (l1 || 1)) * rr];
    const p2: P = [b[0] + ((c[0] - b[0]) / (l2 || 1)) * rr, b[1] + ((c[1] - b[1]) / (l2 || 1)) * rr];
    d += ` L${p1[0]},${p1[1]} Q${b[0]},${b[1]} ${p2[0]},${p2[1]}`;
  }
  const z = pts.at(-1)!;
  return `${d} L${z[0]},${z[1]}`;
}

export function routeEdges(lay: Layout, edges: FlowEdge[], opts: { numbered?: boolean } = {}): (Routed | null)[] {
  const byId = new Map(lay.nodes.map((n) => [n.id, n]));
  const boxes = lay.nodes.map((n) => ({ id: n.id, r: { x: n.x - 6, y: n.y - 6, w: n.w + 12, h: n.h + 12 } }));
  const titles = lay.lanes.map((l) => ({ x: l.x, y: l.y, w: Math.min(l.w, l.name.length * 7 + 28), h: LANE_LABEL - 6 }));
  const segsOf = (pts: P[]) => pts.slice(1).map((q, i) => [pts[i], q] as [P, P]);

  // Pass 1: choose a route shape per edge (shortest edges first so they get the clean paths).
  const order = edges.map((e, i) => i).filter((i) => byId.has(edges[i].from) && byId.has(edges[i].to) && edges[i].from !== edges[i].to);
  const dist = (i: number) => { const a = byId.get(edges[i].from)!, b = byId.get(edges[i].to)!; return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); };
  order.sort((x, y) => dist(x) - dist(y));
  const plan = new Map<number, Plan>();
  const routed: P[][] = [];
  const cost = (pts: P[], a: string, b: string) => {
    let c = 0;
    for (const [p, q] of segsOf(pts)) {
      for (const bx of boxes) if (bx.id !== a && bx.id !== b && segHitsRect(p, q, bx.r)) c += 1000;
      for (const t of titles) if (segHitsRect(p, q, t)) c += 250;
      for (const other of routed) for (const [u, v] of segsOf(other)) { c += collinearOverlap(p, q, u, v) * 8; if (crosses(p, q, u, v)) c += 40; }
      c += Math.hypot(q[0] - p[0], q[1] - p[1]) / 12;
    }
    return c + (pts.length - 2) * 14;
  };
  for (const i of order) {
    const a = byId.get(edges[i].from)!, b = byId.get(edges[i].to)!;
    let best: { p: Plan; pts: P[]; c: number } | null = null;
    // Two-way pairs (goods one way, cash the other) run as parallel lines from the start.
    const pairIdx = edges.findIndex((x, j) => j !== i && x.from === edges[i].to && x.to === edges[i].from);
    const f = pairIdx < 0 ? 0.5 : pairIdx > i ? 0.36 : 0.64;
    for (const p of plansFor(a, b)) {
      const pts = pointsFor(a, b, p, f, f);
      const c = cost(pts, a.id, b.id) + Math.abs(p.off) * 0.6;
      if (!best || c < best.c) best = { p, pts, c };
    }
    plan.set(i, best!.p); routed.push(best!.pts);
  }

  // Pass 2: spread ports on each box side so edges leave/arrive at distinct points, ordered to avoid crossings.
  const ports = new Map<string, { i: number; end: 0 | 1; key: number }[]>();
  for (const [i, p] of plan) {
    const a = byId.get(edges[i].from)!, b = byId.get(edges[i].to)!;
    const ob = [b.x + b.w / 2, b.y + b.h / 2], oa = [a.x + a.w / 2, a.y + a.h / 2];
    const add = (id: string, s: Side, end: 0 | 1, other: number[]) => {
      const k = `${id}:${s}`;
      ports.set(k, [...(ports.get(k) ?? []), { i, end, key: s === "l" || s === "r" ? other[1] : other[0] }]);
    };
    add(a.id, p.s0, 0, ob); add(b.id, p.s1, 1, oa);
  }
  const frac = new Map<string, number>();
  for (const list of ports.values()) {
    list.sort((x, y) => x.key - y.key);
    const n = list.length, span = Math.min(0.7, 0.22 * (n - 1));
    list.forEach((it, k) => frac.set(`${it.i}:${it.end}`, n === 1 ? 0.5 : 0.5 - span / 2 + (span * k) / (n - 1)));
  }

  // Pass 3: final geometry + label placement (pill on the line, away from boxes and other pills).
  const labels: Rect[] = lay.lanes.map((l) => ({ x: l.x, y: l.y, w: Math.min(l.w, l.name.length * 7 + 28), h: LANE_LABEL - 4 }));
  const final = new Map<number, P[]>();
  for (const i of order) {
    const a = byId.get(edges[i].from)!, b = byId.get(edges[i].to)!;
    final.set(i, pointsFor(a, b, plan.get(i)!, frac.get(`${i}:0`) ?? 0.5, frac.get(`${i}:1`) ?? 0.5));
  }
  const allSegs = [...final.values()].flatMap(segsOf);
  return edges.map((e, i) => {
    const pts = final.get(i);
    if (!pts) return null;
    let label: Routed["label"];
    if (e.label) {
      const w = opts.numbered ? 20 : e.label.length * 5.3 + 8;
      let best: { r: Rect; x: number; y: number; c: number } | null = null;
      const segs = segsOf(pts).map((s, k) => ({ s, k, len: Math.hypot(s[1][0] - s[0][0], s[1][1] - s[0][1]) })).sort((x, y) => y.len - x.len);
      for (const { s: [p, q], len } of segs) for (const t of [0.5, 0.35, 0.65, 0.22, 0.78]) for (const side of [0, -1, 1]) {
        const vert = Math.abs(p[0] - q[0]) < 0.5;
        const x = p[0] + (q[0] - p[0]) * t + (vert ? side * (w / 2 + 5) : 0), y = p[1] + (q[1] - p[1]) * t + (vert ? 0 : side * 13);
        const r = { x: x - w / 2, y: y - 9, w, h: 18 };
        const ov = (o: Rect) => Math.max(0, Math.min(r.x + r.w, o.x + o.w) - Math.max(r.x, o.x)) * Math.max(0, Math.min(r.y + r.h, o.y + o.h) - Math.max(r.y, o.y));
        let c = boxes.reduce((s, b) => s + ov(b.r) * 4, 0) + labels.reduce((s, l) => s + ov({ x: l.x - 4, y: l.y - 3, w: l.w + 8, h: l.h + 6 }) * 6, 0);
        for (const [u, v] of allSegs) if (!(u === p && v === q) && segHitsRect(u, v, r)) c += 60;
        if (r.x < -8 || r.x + r.w > lay.width + 8 || r.y < -8 || r.y + r.h > lay.height + 8) c += 5000;
        c += Math.abs(t - 0.5) * 30 + Math.abs(side) * 25 + (side === 0 && len < (Math.abs(p[0] - q[0]) < 0.5 ? 40 : w + 24) ? 200 : 0);
        if (!best || c < best.c) best = { r, x, y, c };
      }
      if (best) { labels.push(best.r); label = { x: best.x, y: best.y, w }; }
    }
    return { d: rounded(pts), pts, label };
  });
}

// ── Manual arrangement ───────────────────────────────────────────────────────
// The editor stores user positions in the auto-layout's coordinate frame. Lanes keep their auto rectangle
// (shifted when the whole lane is dragged) and grow to enclose members wherever they were moved.
// Everything is then normalised to start at 0,0 so the router's bounds checks still hold; `shift` maps
// the stored frame onto the displayed one.
export type Positions = Record<string, { x: number; y: number }>;
export interface Arranged extends Layout { shift: { x: number; y: number }; members: Map<string, string[]> }

export function arrange(base: Layout, pos: Positions = {}, laneOff: Positions = {}): Arranged {
  const members = new Map<string, string[]>();
  base.lanes.forEach((l, i) => members.set(`${l.name}#${i}`, base.nodes.filter((n) => {
    const cx = n.x + n.w / 2, cy = n.y + n.h / 2;
    return cx >= l.x && cx <= l.x + l.w && cy >= l.y && cy <= l.y + l.h;
  }).map((n) => n.id)));
  const nodes = base.nodes.map((n) => (pos[n.id] ? { ...n, x: pos[n.id].x, y: pos[n.id].y } : n));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const lanes = base.lanes.map((l, i) => {
    const key = `${l.name}#${i}`, off = laneOff[key] ?? { x: 0, y: 0 };
    let x0 = l.x + off.x, y0 = l.y + off.y, x1 = x0 + l.w, y1 = y0 + l.h;
    for (const id of members.get(key) ?? []) {
      const n = byId.get(id); if (!n) continue;
      x0 = Math.min(x0, n.x - LANE_PAD); y0 = Math.min(y0, n.y - LANE_LABEL);
      x1 = Math.max(x1, n.x + n.w + LANE_PAD); y1 = Math.max(y1, n.y + n.h + LANE_PAD);
    }
    return { name: l.name, x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  });
  const xs = [...nodes.map((n) => n.x), ...lanes.map((l) => l.x), 0], ys = [...nodes.map((n) => n.y), ...lanes.map((l) => l.y), 0];
  const mx = Math.min(...xs), my = Math.min(...ys);
  const width = Math.max(base.width, ...nodes.map((n) => n.x + n.w), ...lanes.map((l) => l.x + l.w)) - mx;
  const height = Math.max(base.height, ...nodes.map((n) => n.y + n.h), ...lanes.map((l) => l.y + l.h)) - my;
  return {
    nodes: nodes.map((n) => ({ ...n, x: n.x - mx, y: n.y - my })),
    lanes: lanes.map((l) => ({ ...l, x: l.x - mx, y: l.y - my })),
    width, height, shift: { x: -mx, y: -my }, members,
  };
}
