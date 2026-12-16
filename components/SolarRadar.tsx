"use client";

import { azimuthToOrientation } from "@/lib/types";

interface Props {
  azimuth: number;
  windKmh: number;
  outdoorHumidity: number;
  onChangeAzimuth: (val: number) => void;
}

export default function SolarRadar({ azimuth, windKmh, outdoorHumidity, onChangeAzimuth }: Props) {
  const info = azimuthToOrientation(azimuth);
  const rad = ((azimuth - 90) * Math.PI) / 180;
  const cx = 120;
  const cy = 120;
  const r = 82;
  const x2 = cx + r * Math.cos(rad);
  const y2 = cy + r * Math.sin(rad);

  const beamColor =
    info.baseSolarScore >= 80 ? "#10b981" : info.baseSolarScore >= 60 ? "#f59e0b" : "#ef4444";

  return (
    <div className="flex flex-col items-center gap-4 rounded-xl border border-zinc-800 bg-zinc-950 p-5">
      <div className="relative">
        <svg width="240" height="240" viewBox="0 0 240 240" className="overflow-visible">
          <circle cx={cx} cy={cy} r="96" fill="none" stroke="#27272a" strokeWidth="1" />
          <circle cx={cx} cy={cy} r="66" fill="none" stroke="#27272a" strokeDasharray="3 3" strokeWidth="1" />
          <circle cx={cx} cy={cy} r="36" fill="none" stroke="#18181b" strokeWidth="1" />

          <line x1={cx} y1="20" x2={cx} y2="220" stroke="#27272a" strokeWidth="1" />
          <line x1="20" y1={cy} x2="220" y2={cy} stroke="#27272a" strokeWidth="1" />

          <path
            d="M 205 88 A 92 92 0 1 1 35 88"
            fill="none"
            stroke="#f59e0b"
            strokeOpacity="0.35"
            strokeWidth="5"
            strokeLinecap="round"
          />

          <path
            d="M 190 165 A 82 82 0 0 1 50 165"
            fill="none"
            stroke="#fbbf24"
            strokeWidth="4"
            strokeLinecap="round"
          />

          <path
            d="M 55 52 A 92 92 0 0 1 185 52"
            fill="none"
            stroke="#ef4444"
            strokeOpacity="0.45"
            strokeWidth="4"
            strokeDasharray="4 4"
          />

          <text x={cx} y="13" textAnchor="middle" className="fill-red-400 font-mono text-[11px] font-bold">
            N (HUMIDITÉ)
          </text>
          <text x={cx} y="236" textAnchor="middle" className="fill-amber-400 font-mono text-[11px] font-bold">
            S (SOLEIL MAX)
          </text>
          <text x="230" y={cy + 4} textAnchor="middle" className="fill-zinc-400 font-mono text-[11px]">
            E
          </text>
          <text x="10" y={cy + 4} textAnchor="middle" className="fill-zinc-400 font-mono text-[11px]">
            O
          </text>

          <line x1={cx} y1={cy} x2={x2} y2={y2} stroke={beamColor} strokeWidth="3" strokeLinecap="round" />
          <circle cx={x2} cy={y2} r="6" fill={beamColor} />
          <circle cx={cx} cy={cy} r="18" fill="#09090b" stroke={beamColor} strokeWidth="2" />
          <text x={cx} y={cy + 4} textAnchor="middle" className="fill-white font-mono text-[11px] font-bold">
            {azimuth}°
          </text>
        </svg>
      </div>

      <div className="flex flex-wrap justify-center gap-3 font-mono text-[10px] text-zinc-400">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-amber-400" /> Arc Soleil Hiver (Casa)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-red-500" /> Zone Ombre / Moisissure
        </span>
      </div>

      <div className="w-full space-y-1 pt-1">
        <div className="flex justify-between font-mono text-[11px]">
          <span className="text-zinc-400">
            Orientation fenêtre : <strong className="text-white">{info.orientation}</strong>
          </span>
          <span className="text-emerald-400">{info.sunHoursWinter}h soleil / jour (hiver)</span>
        </div>
        <input
          type="range"
          min={0}
          max={359}
          value={azimuth}
          onChange={(e) => onChangeAzimuth(Number(e.target.value))}
          className="w-full accent-emerald-500"
        />
      </div>

      <div className="grid w-full grid-cols-3 gap-2 text-center font-mono text-xs">
        <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2.5">
          <div className="text-[10px] text-zinc-500">VENT LIVE</div>
          <div className="mt-0.5 font-bold text-white">{windKmh} km/h</div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2.5">
          <div className="text-[10px] text-zinc-500">HUMIDITÉ EXT.</div>
          <div className={`mt-0.5 font-bold ${outdoorHumidity > 75 ? "text-amber-400" : "text-white"}`}>
            {outdoorHumidity}%
          </div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2.5">
          <div className="text-[10px] text-zinc-500">SCORE SOLAIRE</div>
          <div className="mt-0.5 font-bold text-emerald-400">{info.baseSolarScore}/100</div>
        </div>
      </div>
    </div>
  );
}
