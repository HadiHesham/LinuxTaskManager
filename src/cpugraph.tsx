import React from "react";

interface CpuTaskManagerGraphProps {
  data: number[];        // history of CPU %, most recent last
  width?: number;
  height?: number;
}

const CpuTaskManagerGraph: React.FC<CpuTaskManagerGraphProps> = ({
  data,
  width = 520,
  height = 220,
}) => {
  // We’ll show up to 60 seconds (60 points)
  const MAX_POINTS = 60;
  const h = height;
  const w = width;

  // Normalize: keep last MAX_POINTS values, pad if shorter
  let series = data.slice(-MAX_POINTS);
  if (series.length === 0) {
    series = [0];
  }
  if (series.length < MAX_POINTS) {
    const first = series[0] ?? 0;
    series = Array(MAX_POINTS - series.length).fill(first).concat(series);
  }

  const maxValue = 100; // CPU % fixed 0–100
  const stepX = w / (MAX_POINTS - 1);

  // Line points
  const linePoints = series
    .map((v, i) => {
      const x = i * stepX;
      const clamped = Math.max(0, Math.min(maxValue, v));
      const y = h - (clamped / maxValue) * h;
      return `${x},${y}`;
    })
    .join(" ");

  // Area path (fill under the curve)
  const areaPath = `M 0 ${h} L ${linePoints} L ${w} ${h} Z`;

  // Grid config
  const horizontalLines = 5; // 0,20,40,60,80,100
  const verticalLines = 6;   // every 10s for 60s window

  return (
    <div className="cpu-taskmgr-card">
      <div className="cpu-taskmgr-header">
        <div>
          <div className="cpu-title">CPU</div>
          <div className="cpu-subtitle">60 seconds</div>
        </div>
        <div className="cpu-percent">
          {series[series.length - 1].toFixed(0)}%
        </div>
      </div>

      <div className="cpu-taskmgr-graph-wrapper">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="cpu-taskmgr-svg"
          preserveAspectRatio="none"
        >
          {/* Grid – horizontal */}
          {Array.from({ length: horizontalLines + 1 }).map((_, i) => {
            const y = (h / horizontalLines) * i;
            return (
              <line
                key={`h-${i}`}
                x1={0}
                y1={y}
                x2={w}
                y2={y}
                className="cpu-grid-line"
              />
            );
          })}

          {/* Grid – vertical */}
          {Array.from({ length: verticalLines + 1 }).map((_, i) => {
            const x = (w / verticalLines) * i;
            return (
              <line
                key={`v-${i}`}
                x1={x}
                y1={0}
                x2={x}
                y2={h}
                className="cpu-grid-line"
              />
            );
          })}

          {/* Filled area */}
          <path d={areaPath} className="cpu-area" />

          {/* Outline line */}
          <polyline
            fill="none"
            className="cpu-line"
            points={linePoints}
          />
        </svg>
      </div>

      <div className="cpu-axis">
        <span>0%</span>
        <span>100%</span>
      </div>
    </div>
  );
};

export default CpuTaskManagerGraph;
