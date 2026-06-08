import { motion } from 'framer-motion';
import type { ReactNode } from 'react';

interface StatCardProps {
  label: string;
  value: ReactNode;
  unit?: string;
  hint?: string;
  accent?: 'violet' | 'cyan' | 'magenta' | 'lime' | 'amber' | 'red';
  delay?: number;
  small?: boolean;
}

const accentMap: Record<NonNullable<StatCardProps['accent']>, { text: string; ring: string; glow: string }> = {
  violet: { text: 'text-neon-violet', ring: 'ring-neon-violet/40', glow: 'shadow-neon-violet/20' },
  cyan: { text: 'text-neon-cyan', ring: 'ring-neon-cyan/40', glow: 'shadow-neon-cyan/20' },
  magenta: { text: 'text-neon-magenta', ring: 'ring-neon-magenta/40', glow: 'shadow-neon-magenta/20' },
  lime: { text: 'text-neon-lime', ring: 'ring-neon-lime/40', glow: 'shadow-neon-lime/20' },
  amber: { text: 'text-amber-300', ring: 'ring-amber-400/40', glow: 'shadow-amber-500/20' },
  red: { text: 'text-red-400', ring: 'ring-red-400/40', glow: 'shadow-red-500/20' },
};

export function StatCard({ label, value, unit, hint, accent = 'violet', delay = 0, small = false }: StatCardProps) {
  const a = accentMap[accent];
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.35 }}
      className={`relative overflow-hidden rounded-xl border border-white/5 bg-black/40 ${a.ring} ring-1 p-3 backdrop-blur-md ${small ? '' : 'min-h-[88px]'}`}
    >
      <div className={`absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-current to-transparent opacity-50 ${a.text}`} />
      <div className="flex items-baseline justify-between">
        <span className="text-[10px] uppercase tracking-[0.18em] text-white/50">{label}</span>
        {unit && <span className="text-[10px] text-white/40">{unit}</span>}
      </div>
      <div className={`mt-1 font-display ${small ? 'text-lg' : 'text-2xl'} font-semibold tabular-nums ${a.text}`}>
        {value}
      </div>
      {hint && <div className="mt-1 text-[10px] text-white/40">{hint}</div>}
    </motion.div>
  );
}
