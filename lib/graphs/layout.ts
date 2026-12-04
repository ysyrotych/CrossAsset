// Deterministic layered layout for logic maps (the LLM only supplies structure, never coordinates).

import type { FlowEdge, FlowNode, FlowSpec } from "./types";

export interface Placed extends FlowNode { x: number; y: number; w: number; h: number; rank: number }
export interface Lane { name: string; y: number; h: number }
export interface Layout { nodes: Placed[]; lanes: Lane[]; width: number; height: number }

const W = 172, H_SUB = 60, H = 46, COL_GAP = 120, ROW_GAP = 18, LANE_PAD = 16, LANE_LABEL = 26;

function ranks(nodes: FlowNode[], edges: FlowEdge[]): Map<string, number> {
  const out = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  // Drop back edges (cycles) for ranking only.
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

export function layoutFlow(spec: FlowSpec): Layout {
  const { nodes, edges } = spec;
  const r = ranks(nodes, edges);
  const h = (n: FlowNode) => (n.sub ? H_SUB : H);

  if (spec.orientation === "TB") {
    const byRank = new Map<number, FlowNode[]>();
    nodes.forEach((n) => byRank.set(r.get(n.id)!, [...(byRank.get(r.get(n.id)!) ?? []), n]));
    const maxRank = Math.max(0, ...byRank.keys());
    const order = new Map<string, number>();
    for (let k = 0; k <= maxRank; k++) {          // barycenter ordering, one sweep is enough for small trees
      const row = byRank.get(k) ?? [];
      row.sort((a, b) => bary(a) - bary(b));
      row.forEach((n, i) => order.set(n.id, i));
    }
    function bary(n: FlowNode) {
      const parents = edges.filter((e) => e.to === n.id).map((e) => order.get(e.from)).filter((x): x is number => x != null);
      return parents.length ? parents.reduce((a, b) => a + b, 0) / parents.length : 0;
    }
    const widest = Math.max(...[...byRank.values()].map((row) => row.length));
    const width = widest * (W + 28) + 40;
    const placed: Placed[] = [];
    for (let k = 0; k <= maxRank; k++) {
      const row = byRank.get(k) ?? [];
      const rowW = row.length * (W + 28) - 28;
      row.forEach((n, i) => placed.push({ ...n, rank: k, w: W, h: h(n), x: (width - rowW) / 2 + i * (W + 28), y: 20 + k * (H_SUB + 64) }));
    }
    return { nodes: placed, lanes: [], width, height: 40 + (maxRank + 1) * (H_SUB + 64) };
  }

  // Left→right with swimlanes. Columns are compressed per lane so wide flows stay readable:
  // each lane gets as many columns as it has boxes, ordered by flow rank.
  const laneNames = [...new Set(nodes.map((n) => n.lane || "Main"))];
  const maxRank = Math.max(0, ...r.values());
  const laneNodes = laneNames.map((name) => nodes.filter((n) => (n.lane || "Main") === name).sort((x, y) => r.get(x.id)! - r.get(y.id)!));
  const cols = Math.max(2, Math.min(5, Math.max(...laneNodes.map((l) => l.length))));
  const colOf = new Map<string, number>();
  for (const list of laneNodes) {
    let prev = -1;
    list.forEach((n, i) => {
      const want = Math.round((r.get(n.id)! / (maxRank || 1)) * (cols - 1));
      const room = cols - (list.length - i);           // leave space for the rest
      const c = Math.max(prev + 1, Math.min(want, room));
      colOf.set(n.id, Math.min(c, cols - 1)); prev = c;
    });
  }
  const lanes: Lane[] = [];
  const placed: Placed[] = [];
  let y = 0;
  laneNames.forEach((name, li) => {
    let laneH = 0;
    const stack = new Map<number, number>();
    for (const n of laneNodes[li]) {
      const c = colOf.get(n.id)!;
      const yy = stack.get(c) ?? 0;
      placed.push({ ...n, rank: c, w: W, h: h(n), x: 24 + c * (W + COL_GAP), y: y + LANE_LABEL + yy });
      stack.set(c, yy + h(n) + ROW_GAP);
      laneH = Math.max(laneH, yy + h(n));
    }
    lanes.push({ name, y, h: laneH + LANE_LABEL + LANE_PAD });
    y += laneH + LANE_LABEL + LANE_PAD + 14;
  });
  return { nodes: placed, lanes: laneNames.length > 1 ? lanes : [], width: 48 + cols * (W + COL_GAP) - COL_GAP, height: y };
}

type P = [number, number];
export interface Routed { d: string; bez: [P, P, P, P]; label?: { x: number; y: number; w: number } }

const bezAt = ([p0, p1, p2, p3]: [P, P, P, P], t: number): P => {
  const u = 1 - t;
  return [u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
          u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]];
};

// Routes all edges: spreads connection ports along each box side (so parallel edges don't stack),
// then places labels along each curve where they don't collide with boxes or earlier labels.
export function routeEdges(lay: Layout, edges: FlowEdge[], tb: boolean): (Routed | null)[] {
  const byId = new Map(lay.nodes.map((n) => [n.id, n]));
  const side = (a: Placed, b: Placed): "fwd" | "same" | "back" => (tb ? "fwd" : b.rank > a.rank ? "fwd" : b.rank === a.rank ? "same" : "back");
  const outs = new Map<string, number[]>(), ins = new Map<string, number[]>();
  edges.forEach((e, i) => {
    const a = byId.get(e.from), b = byId.get(e.to);
    if (!a || !b || side(a, b) !== "fwd") return;
    outs.set(a.id, [...(outs.get(a.id) ?? []), i]);
    ins.set(b.id, [...(ins.get(b.id) ?? []), i]);
  });
  const port = new Map<string, number>(); // `${i}:out|in` → offset along side (fraction 0..1)
  const assign = (m: Map<string, number[]>, key: "out" | "in") => {
    for (const [id, list] of m) {
      const other = (i: number) => byId.get(key === "out" ? edges[i].to : edges[i].from)!;
      list.sort((x, y) => (tb ? other(x).x - other(y).x : other(x).y - other(y).y));
      list.forEach((i, k) => port.set(`${i}:${key}`, (k + 1) / (list.length + 1)));
      void id;
    }
  };
  assign(outs, "out"); assign(ins, "in");

  const boxes = lay.nodes.map((n) => ({ x: n.x - 4, y: n.y - 4, w: n.w + 8, h: n.h + 8 }));
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  const overlap = (r: { x: number; y: number; w: number; h: number }) =>
    [...boxes, ...placed].reduce((acc, b) => acc + Math.max(0, Math.min(r.x + r.w, b.x + b.w) - Math.max(r.x, b.x)) * Math.max(0, Math.min(r.y + r.h, b.y + b.h) - Math.max(r.y, b.y)), 0);

  return edges.map((e, i) => {
    const a = byId.get(e.from), b = byId.get(e.to);
    if (!a || !b || a === b) return null;
    let bez: [P, P, P, P];
    const k = side(a, b);
    if (tb) {
      const p0: P = [a.x + a.w * (port.get(`${i}:out`) ?? 0.5), a.y + a.h], p3: P = [b.x + b.w * (port.get(`${i}:in`) ?? 0.5), b.y];
      const c = Math.max(30, (p3[1] - p0[1]) / 2);
      bez = [p0, [p0[0], p0[1] + c], [p3[0], p3[1] - c], p3];
    } else if (k === "fwd") {
      const p0: P = [a.x + a.w, a.y + a.h * (port.get(`${i}:out`) ?? 0.5)], p3: P = [b.x, b.y + b.h * (port.get(`${i}:in`) ?? 0.5)];
      const c = Math.max(36, (p3[0] - p0[0]) / 2);
      bez = [p0, [p0[0] + c, p0[1]], [p3[0] - c, p3[1]], p3];
    } else if (k === "same") {
      const down = b.y > a.y;
      const p0: P = [a.x + a.w * 0.7, down ? a.y + a.h : a.y], p3: P = [b.x + b.w * 0.7, down ? b.y : b.y + b.h];
      bez = [p0, [p0[0] + 24, (p0[1] + p3[1]) / 2], [p3[0] + 24, (p0[1] + p3[1]) / 2], p3];
    } else {
      const p0: P = [a.x, a.y + a.h * 0.5], p3: P = [b.x + b.w, b.y + b.h * 0.5];
      const c = Math.max(40, (p0[0] - p3[0]) / 2);
      bez = [p0, [p0[0] - c, p0[1]], [p3[0] + c, p3[1]], p3];
    }
    const d = `M${bez[0][0]},${bez[0][1]} C${bez[1][0]},${bez[1][1]} ${bez[2][0]},${bez[2][1]} ${bez[3][0]},${bez[3][1]}`;
    let label: Routed["label"];
    if (e.label) {
      const w = e.label.length * 5.6 + 12;
      let best: { r: { x: number; y: number; w: number; h: number }; x: number; y: number; cost: number } | null = null;
      outer: for (const dy of [0, -13, 13]) for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.22, 0.78]) {
        const [x, y0] = bezAt(bez, t);
        const y = y0 + dy;
        const r = { x: x - w / 2, y: y - 9, w, h: 18 };
        const cost = overlap(r) + Math.abs(dy) * 2 + Math.abs(t - 0.5) * 40;
        if (!best || cost < best.cost) best = { r, x, y, cost };
        if (overlap(r) === 0) break outer;
      }
      if (best) { placed.push(best.r); label = { x: best.x, y: best.y, w }; }
    }
    return { d, bez, label };
  });
}
