import { useEffect, useRef, useState } from "react";
import * as d3 from "d3-force";

const WIDTH = 500;
const HEIGHT = 400;

function nodeRadius(node) {
  if (node.type === "user") return 24;
  if (node.type === "theme") return Math.min(8 + node.weight * 2, 22);
  return 4 + node.weight * 2;
}

function nodeFill(node) {
  if (node.type === "user") return "var(--coral)";
  if (node.type === "theme") return "var(--ink)";
  return "#f5f0e8";
}

function truncate(s, max = 15) {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export default function InterestGraph({ data }) {
  const svgRef = useRef(null);
  const [nodes, setNodes] = useState([]);
  const [edges, setEdges] = useState([]);

  useEffect(() => {
    if (!data || data.nodes.length === 0) {
      setNodes([]);
      setEdges([]);
      return;
    }

    const simNodes = data.nodes.map((n) => ({ ...n }));
    const nodeById = new Map(simNodes.map((n) => [n.id, n]));
    const simEdges = data.edges
      .filter((e) => nodeById.has(e.source) && nodeById.has(e.target))
      .map((e) => ({ source: e.source, target: e.target }));

    const simulation = d3
      .forceSimulation(simNodes)
      .force(
        "link",
        d3
          .forceLink(simEdges)
          .id((d) => d.id)
          .distance(80),
      )
      .force("charge", d3.forceManyBody().strength(-200))
      .force("center", d3.forceCenter(WIDTH / 2, HEIGHT / 2))
      .force(
        "collide",
        d3.forceCollide().radius((d) => nodeRadius(d) + 4),
      );

    simulation.on("tick", () => {
      setNodes([...simulation.nodes()]);
      setEdges([...(simulation.force("link")?.links() ?? [])]);
    });

    simulation.on("end", () => {
      setNodes([...simulation.nodes()]);
      setEdges([...(simulation.force("link")?.links() ?? [])]);
    });

    return () => {
      simulation.stop();
    };
  }, [data]);

  if (!data || data.nodes.length === 0) return null;

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      style={{ width: "100%", maxHeight: HEIGHT }}
      aria-label="Interest graph"
    >
      {edges.map((e, i) => {
        const src = e.source;
        const tgt = e.target;
        if (src.x == null || src.y == null || tgt.x == null || tgt.y == null) return null;
        return (
          <line
            key={i}
            x1={src.x}
            y1={src.y}
            x2={tgt.x}
            y2={tgt.y}
            stroke="var(--chalk)"
            strokeOpacity={0.25}
            strokeWidth={1}
          />
        );
      })}

      {nodes.map((n) => {
        if (n.x == null || n.y == null) return null;
        const r = nodeRadius(n);
        const showLabel = n.type === "user" || n.type === "theme";
        return (
          <g key={n.id} transform={`translate(${n.x},${n.y})`}>
            <circle
              r={r}
              fill={nodeFill(n)}
              {...(n.type === "theme" ? { stroke: "var(--chalk)", strokeWidth: 1.5 } : {})}
            />
            <title>{n.label}</title>
            {showLabel && (
              <text
                textAnchor="middle"
                dy="0.35em"
                fontSize={11}
                fill={n.type === "user" ? "#fff" : "var(--chalk)"}
                style={{ pointerEvents: "none", userSelect: "none" }}
              >
                {truncate(n.label)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
