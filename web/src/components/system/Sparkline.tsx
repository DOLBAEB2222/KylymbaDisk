import { useEffect, useId, useState } from 'react';

interface SparklineProps {
  data: number[];
  max?: number;
  height?: number;
  color?: string;
  fill?: string;
  className?: string;
  smooth?: boolean;
  label?: string;
}

export function Sparkline({
  data,
  max,
  height = 36,
  color = '#a855f7',
  fill = 'rgba(168,85,247,0.25)',
  className,
  smooth = true,
  label,
}: SparklineProps) {
  const gradId = `spark-grad-${useId()}`;
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // Defensive: drop NaN/Infinity/negative so the SVG path stays valid.
  const safe = data.map((v) => (Number.isFinite(v) && v >= 0 ? v : 0));
  if (safe.length < 2) {
    return (
      <svg
        className={className}
        width="100%"
        height={height}
        role="img"
        aria-label={label ?? 'sparkline'}
        aria-hidden="true"
      />
    );
  }

  const w = 100;
  const h = height;
  const peak = max ?? Math.max(...safe, 1);
  const pts = safe.map((v, i) => {
    const x = (i / (safe.length - 1)) * w;
    const y = h - (v / peak) * (h - 2) - 1;
    return [x, y] as const;
  });

  const linePath = smooth
    ? pts.reduce((acc, [x, y], i) => {
        if (i === 0) return `M ${x.toFixed(2)} ${y.toFixed(2)}`;
        const [px, py] = pts[i - 1];
        const cx = (px + x) / 2;
        return `${acc} Q ${cx.toFixed(2)} ${py.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)}`;
      }, '')
    : pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`).join(' ');

  const fillPath = `${linePath} L ${w} ${h} L 0 ${h} Z`;

  return (
    <svg
      className={className}
      width="100%"
      height={height}
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label ?? `sparkline, last ${safe.at(-1)?.toFixed(0)} of peak ${peak.toFixed(0)}`}
      style={{ opacity: mounted ? 1 : 0, transition: 'opacity 200ms' }}
    >
      <defs>
        <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.5" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={fillPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
