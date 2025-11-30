// src/MemoryTaskManagerGraph.tsx
import React from "react";

interface Props {
  data: number[]; // memory usage in MB over time
}

const MemoryTaskManagerGraph: React.FC<Props> = ({ data }) => {
  const width = 600;
  const height = 220;
  const padding = 24;

  const maxVal = Math.max(1, ...data); // avoid divide-by-zero
  const n = data.length || 1;
  const dx = (width - 2 * padding) / (n - 1 || 1);

  let d = "";
  data.forEach((v, i) => {
    const x = padding + i * dx;
    const yNorm = 1 - v / maxVal; // 0 at bottom, 1 at top
    const y = padding + yNorm * (height - 2 * padding);
    d += i === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`;
  });

  const lastVal = data.length ? data[data.length - 1] : 0;

  return (
    <div className="graph-card">
      <div className="graph-header">
        <div>
          <div className="graph-title">Memory</div>
          <div className="graph-subtitle">60 seconds</div>
        </div>
        <div className="graph-value">
          {lastVal.toFixed(1)} MB
        </div>
      </div>

      <svg width={width} height={height} className="graph-svg">
        {/* background */}
        <rect
          x={0}
          y={0}
          width={width}
          height={height}
          rx={12}
          className="graph-bg"
        />

        {/* horizontal grid lines */}
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const y = padding + frac * (height - 2 * padding);
          return (
            <line
              key={frac}
              x1={padding}
              x2={width - padding}
              y1={y}
              y2={y}
              className="graph-grid-line"
            />
          );
        })}

        {/* memory line */}
        {data.length > 0 && <path d={d} className="graph-line" />}

        {/* X-axis labels */}
        <text
          x={padding}
          y={height - 6}
          className="graph-axis-label"
        >
          0s
        </text>
        <text
          x={width - padding}
          y={height - 6}
          textAnchor="end"
          className="graph-axis-label"
        >
          60s
        </text>
      </svg>
    </div>
  );
};

export default MemoryTaskManagerGraph;
