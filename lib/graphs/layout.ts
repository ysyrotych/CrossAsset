// Deterministic layered layout for logic maps (the LLM only supplies structure, never coordinates).

import type { FlowEdge, FlowNode, FlowSpec } from "./types";

export interface Placed extends FlowNode { x: number; y: number; w: number; h: number; rank: number }
export interface Lane { name: string; y: number; h: number }
export interface Layout { nodes: Placed[]; lanes: Lane[]; width: number; height: number }

const W = 172, H_SUB = 60, H = 46, COL_GAP = 84, ROW_GAP = 18, LANE_PAD = 16, LANE_LABEL = 26;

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

  // Left→right with swimlanes: x = rank column, y = lane band.
  const laneNames = [...new Set(nodes.map((n) => n.lane || "Main"))];
  const maxRank = Math.max(0, ...r.values());
  const lanes: Lane[] = [];
  const placed: Placed[] = [];
  let y = 0;
  for (const name of laneNames) {
    const inLane = nodes.filter((n) => (n.lane || "Main") === name);
    let laneH = 0;
    const cols = new Map<number, number>();
    for (const n of inLane) {
      const k = r.get(n.id)!;
      const yy = cols.get(k) ?? 0;
      placed.push({ ...n, rank: k, w: W, h: h(n), x: 24 + k * (W + COL_GAP), y: y + LANE_LABEL + yy });
      cols.set(k, yy + h(n) + ROW_GAP);
      laneH = Math.max(laneH, yy + h(n));
    }
    lanes.push({ name, y, h: laneH + LANE_LABEL + LANE_PAD });
    y += laneH + LANE_LABEL + LANE_PAD + 10;
  }
  return { nodes: placed, lanes: laneNames.length > 1 ? lanes : [], width: 48 + (maxRank + 1) * (W + COL_GAP) - COL_GAP, height: y };
}

export function edgePath(a: Placed, b: Placed, tb: boolean): { d: string; mx: number; my: number } {
  if (tb) {
    const x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = b.x + b.w / 2, y2 = b.y;
    const c = Math.max(30, (y2 - y1) / 2);
    return { d: `M${x1},${y1} C${x1},${y1 + c} ${x2},${y2 - c} ${x2},${y2}`, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 };
  }
  if (b.rank > a.rank) {
    const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2;
    const c = Math.max(36, (x2 - x1) / 2);
    return { d: `M${x1},${y1} C${x1 + c},${y1} ${x2 - c},${y2} ${x2},${y2}`, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 };
  }
  if (b.rank === a.rank) { // vertical neighbour in same column
    const down = b.y > a.y;
    const x1 = a.x + a.w / 2 + 18, y1 = down ? a.y + a.h : a.y, x2 = b.x + b.w / 2 + 18, y2 = down ? b.y : b.y + b.h;
    return { d: `M${x1},${y1} L${x2},${y2}`, mx: x1, my: (y1 + y2) / 2 };
  }
  // backward edge: loop over the top
  const x1 = a.x + a.w / 2, y1 = a.y, x2 = b.x + b.w / 2, y2 = b.y;
  const top = Math.min(y1, y2) - 34;
  return { d: `M${x1},${y1} C${x1},${top} ${x2},${top} ${x2},${y2}`, mx: (x1 + x2) / 2, my: top + 6 };
}
