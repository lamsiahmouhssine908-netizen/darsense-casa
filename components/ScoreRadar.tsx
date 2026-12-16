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
  const maxR = 78;

  const pt = (val: number, angleDeg: number) => {
    const rad = ((angleDeg - 90) * Math.PI) / 180;
    const r = (Math.max(10, Math.min(100, val)) / 100) * maxR;
    return `${(cx + r * Math.cos(rad)).toFixed(1)},${(cy + r * Math.sin(rad)).toFixed(1)}`;
  };

  const polygon = [pt(solar, 0), pt(acoustic, 90), pt(wall, 180), pt(network, 270)].join(" ");

  return (
    <div className="print-card flex flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
      <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
        Empreinte Qualité de Vie (4 Axes)
      </div>
      <svg width="220" height="220" viewBox="0 0 220 220">
        {[0.33, 0.66, 1].map((scale) => (
          <polygon
            key={scale}
            points={`${cx},${cy - maxR * scale} ${cx + maxR * scale},${cy} ${cx},${cy + maxR * scale} ${cx - maxR * scale},${cy}`}
            fill="none"
            stroke="#27272a"
            strokeWidth="1"
          />
        ))}
        <line x1={cx} y1={cy - maxR} x2={cx} y2={cy + maxR} stroke="#27272a" />
        <line x1={cx - maxR} y1={cy} x2={cx + maxR} y2={cy} stroke="#27272a" />

        <polygon points={polygon} fill="#10b981" fillOpacity="0.22" stroke="#10b981" strokeWidth="2.5" />

        <text x={cx} y="18" textAnchor="middle" className="fill-zinc-300 font-mono text-[10px]">
          SOLEIL ({solar})
        </text>
        <text x="202" y={cy + 3} textAnchor="middle" className="fill-zinc-300 font-mono text-[10px]">
          SON ({acoustic})
        </text>
        <text x={cx} y="210" textAnchor="middle" className="fill-zinc-300 font-mono text-[10px]">
          MURS ({wall})
        </text>
        <text x="22" y={cy + 3} textAnchor="middle" className="fill-zinc-300 font-mono text-[10px]">
          4G ({network})
        </text>
      </svg>
    </div>
  );
}
