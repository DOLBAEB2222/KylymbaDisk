interface GaugeProps {
  value: number;
  max?: number;
  label: string;
  unit?: string;
  size?: number;
  thickness?: number;
  color?: string;
  warn?: number;
  crit?: number;
}

export function Gauge({
  value,
  max = 100,
  label,
  unit = '%',
  size = 110,
  thickness = 8,
  color = '#a855f7',
  warn = 70,
  crit = 90,
}: GaugeProps) {
  const v = Math.max(0, Math.min(value, max));
  const pct = v / max;
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - pct);
  const ringColor = pct >= crit / 100 ? '#f43f5e' : pct >= warn / 100 ? '#fbbf24' : color;
  return (
    <div className="flex flex-col items-center">
      <svg
        width={size}
        height={size}
        className="-rotate-90"
        role="img"
        aria-label={`${label}: ${Math.round(v)}${unit}`}
      >
        <title>{`${label}: ${Math.round(v)}${unit}`}</title>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="rgba(255,255,255,0.12)"
          strokeWidth={thickness}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={ringColor}
          strokeWidth={thickness}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 400ms ease, stroke 300ms' }}
        />
      </svg>
      <div
        className="-mt-[68px] flex flex-col items-center"
        style={{ marginTop: -size * 0.62 }}
      >
        <span className="font-display text-2xl font-semibold tabular-nums text-white">
          {Math.round(v)}
          <span className="text-sm text-white/40">{unit}</span>
        </span>
      </div>
      <span className="mt-2 text-[10px] uppercase tracking-[0.2em] text-white/50">{label}</span>
    </div>
  );
}
