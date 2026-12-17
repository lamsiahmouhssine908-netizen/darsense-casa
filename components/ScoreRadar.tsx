"use client";

interface Props {
  solar: number;
  acoustic: number;
  wall: number;
  network: number;
}

export default function ScoreRadar({ solar, acoustic, wall, network }: Props) {
  const cx = 110;
  const cy = 110;
  const maxR = 76;

  const pt = (val: number, angleDeg: number) => {
    const rad = ((angleDeg - 90) * Math.PI) / 180;
    const r = (Math.max(10, Math.min(100, val)) / 100) * maxR;
    return `${(cx + r * Math.cos(rad)).toFixed(1)},${(cy + r * Math.sin(rad)).toFixed(1)}`;
  };

  const polygon = [pt(solar, 0), pt(acoustic, 90), pt(wall, 180), pt(network, 270)].join(" ");

  return (
    <div className="print-card flex flex-col items-center justify-center rounded-2xl border border-[#CBD5E1] bg-[#F9FAFC] p-4 dark:border-white/[0.10] dark:bg-white/[0.03]">
      <svg width="220" height="220" viewBox="0 0 220 220" className="overflow-visible">
        {[0.33, 0.66, 1].map((scale) => (
          <polygon
            key={scale}
            points={`${cx},${cy - maxR * scale} ${cx + maxR * scale},${cy} ${cx},${cy + maxR * scale} ${cx - maxR * scale},${cy}`}
            fill="none"
            className="stroke-[#CBD5E1] dark:stroke-white/12"
            strokeWidth="1"
          />
        ))}
        <line
          x1={cx}
          y1={cy - maxR}
          x2={cx}
          y2={cy + maxR}
          className="stroke-[#CBD5E1]/80 dark:stroke-white/10"
        />
        <line
          x1={cx - maxR}
          y1={cy}
          x2={cx + maxR}
          y2={cy}
          className="stroke-[#CBD5E1]/80 dark:stroke-white/10"
        />

        <polygon
          points={polygon}
          fill="#10B981"
          fillOpacity="0.2"
          className="stroke-[#465568] dark:stroke-white"
          strokeWidth="2"
        />

        <text
          x={cx}
          y="18"
          textAnchor="middle"
          className="fill-[#465568] text-[11px] font-semibold dark:fill-slate-200"
        >
          Soleil {solar}
        </text>
        <text
          x="204"
          y={cy + 4}
          textAnchor="middle"
          className="fill-[#465568] text-[11px] font-semibold dark:fill-slate-200"
        >
          Son {acoustic}
        </text>
        <text
          x={cx}
          y="210"
          textAnchor="middle"
          className="fill-[#465568] text-[11px] font-semibold dark:fill-slate-200"
        >
          Murs {wall}
        </text>
        <text
          x="16"
          y={cy + 4}
          textAnchor="middle"
          className="fill-[#465568] text-[11px] font-semibold dark:fill-slate-200"
        >
          4G {network}
        </text>
      </svg>
    </div>
  );
}
