"use client";

import type { FlowDiagramSpec, FlowNode, FlowEdge } from "@/lib/graphs/types";
import { FLOW_NODE_COLORS } from "@/lib/graphs/formatting";

interface Props {
  spec: FlowDiagramSpec;
  width?: number;
  height?: number;
}

// Compute arrow endpoint on node border
function arrowEndpoint(from: FlowNode, to: FlowNode) {
  const fx = from.x + from.width / 2;
  const fy = from.y + from.height / 2;
  const tx = to.x + to.width / 2;
  const ty = to.y + to.height / 2;

  // Find intersection with target node border
  const dx = tx - fx;
  const dy = ty - fy;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  const nx = dx / len;
  const ny = dy / len;

  // Edge of target box
  const ex = tx - nx * (to.width / 2 + 2);
  const ey = ty - ny * (to.height / 2 + 2);
  const sx = fx + nx * (from.width / 2 + 2);
  const sy = fy + ny * (from.height / 2 + 2);

  return { sx, sy, ex, ey, mx: (sx + ex) / 2, my: (sy + ey) / 2 };
}

function NodeShape({ node }: { node: FlowNode }) {
  const colors = FLOW_NODE_COLORS[node.type] ?? FLOW_NODE_COLORS.entity;

  if (node.type === "decision") {
    // Diamond shape
    const cx = node.x + node.width / 2;
    const cy = node.y + node.height / 2;
    const w2 = node.width / 2;
    const h2 = node.height / 2;
    const pts = `${cx},${cy - h2} ${cx + w2},${cy} ${cx},${cy + h2} ${cx - w2},${cy}`;
    return (
      <g>
        <polygon points={pts} fill={colors.bg} stroke={colors.border} strokeWidth={1.5} />
        <text x={cx} y={cy + 1} textAnchor="middle" dominantBaseline="middle" fontSize={10} fill={colors.text} fontWeight={600}>
          {node.label}
        </text>
      </g>
    );
  }

  return (
    <g>
      <rect
        x={node.x}
        y={node.y}
        width={node.width}
        height={node.height}
        rx={node.type === "external" ? 20 : 4}
        fill={colors.bg}
        stroke={colors.border}
        strokeWidth={node.type === "entity" ? 2 : 1.5}
      />
      <text
        x={node.x + node.width / 2}
        y={node.y + node.height / 2 - (node.sublabel ? 7 : 0)}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={11}
        fontWeight={700}
        fill={colors.text}
        fontFamily="'Inter', sans-serif"
      >
        {node.label}
      </text>
      {node.sublabel && (
        <text
          x={node.x + node.width / 2}
          y={node.y + node.height / 2 + 10}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={9}
          fill={colors.text}
          opacity={0.7}
        >
          {node.sublabel}
        </text>
      )}
    </g>
  );
}

function EdgeShape({ edge, nodes }: { edge: FlowEdge; nodes: FlowNode[] }) {
  const fromNode = nodes.find((n) => n.id === edge.from);
  const toNode = nodes.find((n) => n.id === edge.to);
  if (!fromNode || !toNode) return null;

  const { sx, sy, ex, ey, mx, my } = arrowEndpoint(fromNode, toNode);

  const dash = edge.style === "dashed" ? "6,3" : edge.style === "dotted" ? "2,3" : "none";
  const color = "#64748b";

  const path = `M ${sx} ${sy} Q ${mx} ${my - 20} ${ex} ${ey}`;

  return (
    <g>
      <path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        strokeDasharray={dash === "none" ? undefined : dash}
        markerEnd={edge.arrow !== "none" ? "url(#arrowhead)" : undefined}
        markerStart={edge.arrow === "bidirectional" ? "url(#arrowhead-start)" : undefined}
      />
      {edge.label && (
        <text
          x={mx}
          y={my - 24}
          textAnchor="middle"
          fontSize={9}
          fill={color}
          fontFamily="'Inter', sans-serif"
        >
          {edge.label}
        </text>
      )}
    </g>
  );
}

export default function FlowDiagram({ spec, width = 900, height = 560 }: Props) {
  // Compute viewBox from actual node positions
  const allX = spec.nodes.map((n) => n.x);
  const allY = spec.nodes.map((n) => n.y);
  const allX2 = spec.nodes.map((n) => n.x + n.width);
  const allY2 = spec.nodes.map((n) => n.y + n.height);
  const minX = Math.min(0, ...allX) - 20;
  const minY = Math.min(0, ...allY) - 20;
  const maxX = Math.max(width, ...allX2) + 20;
  const maxY = Math.max(height, ...allY2) + 60;

  return (
    <div style={{ fontFamily: "'Inter', sans-serif" }}>
      {/* Title */}
      <div style={{ marginBottom: 12 }}>
        <p style={{ fontSize: 13, fontWeight: 700, color: "#0c1b38", margin: 0 }}>{spec.title}</p>
        {spec.subtitle && <p style={{ fontSize: 11, color: "#6b7280", margin: "2px 0 0" }}>{spec.subtitle}</p>}
      </div>

      {/* SVG diagram */}
      <svg
        viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`}
        style={{ width: "100%", height: "auto", maxHeight: 560, background: "#fafafa", borderRadius: 8, border: "1px solid #e5e7eb" }}
      >
        <defs>
          <marker id="arrowhead" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
            <polygon points="0 0, 8 3, 0 6" fill="#64748b" />
          </marker>
          <marker id="arrowhead-start" markerWidth="8" markerHeight="6" refX="0" refY="3" orient="auto-start-reverse">
            <polygon points="0 0, 8 3, 0 6" fill="#64748b" />
          </marker>
        </defs>

        {/* Edges first (behind nodes) */}
        {spec.edges.map((e) => (
          <EdgeShape key={e.id} edge={e} nodes={spec.nodes} />
        ))}

        {/* Nodes */}
        {spec.nodes.map((n) => (
          <NodeShape key={n.id} node={n} />
        ))}
      </svg>

      {/* Legend */}
      <div style={{ display: "flex", gap: 16, marginTop: 10, flexWrap: "wrap" }}>
        {Object.entries(FLOW_NODE_COLORS).map(([type, colors]) => (
          <div key={type} style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <div style={{ width: 10, height: 10, background: colors.bg, border: `1.5px solid ${colors.border}`, borderRadius: 2 }} />
            <span style={{ fontSize: 9, color: "#6b7280", textTransform: "capitalize" }}>{type}</span>
          </div>
        ))}
      </div>

      {/* Source & branding */}
      {(spec.source_text || spec.branding.show_footer) && (
        <div style={{ marginTop: 10, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 9, color: "#9ca3af" }}>{spec.source_text}</span>
          {spec.branding.show_footer && (
            <span style={{ fontSize: 9, color: "#9ca3af" }}>{spec.branding.tagline}</span>
          )}
        </div>
      )}
    </div>
  );
}
