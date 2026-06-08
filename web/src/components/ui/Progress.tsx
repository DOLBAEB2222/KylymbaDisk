import { cn } from '../../lib/utils';

export interface ProgressProps {
  value: number;
  max?: number;
  variant?: 'primary' | 'accent' | 'success' | 'warning';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  showValue?: boolean;
  indeterminate?: boolean;
}

const COLORS = {
  primary: 'from-primary to-accent',
  accent: 'from-accent to-rose-500',
  success: 'from-emerald-500 to-emerald-300',
  warning: 'from-amber-500 to-amber-300',
} as const;

const HEIGHTS = { sm: 'h-1', md: 'h-2', lg: 'h-3' } as const;

export function Progress({ value, max = 100, variant = 'primary', size = 'md', className, showValue, indeterminate }: ProgressProps) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className={cn('relative w-full overflow-hidden rounded-full bg-surface-3', HEIGHTS[size], className)}>
      <div
        className={cn(
          'h-full rounded-full bg-gradient-to-r transition-all duration-200',
          COLORS[variant],
          indeterminate && 'animate-pulse',
        )}
        style={{ width: indeterminate ? '100%' : `${pct}%` }}
      />
      {showValue && (
        <div className="absolute inset-0 flex items-center justify-center text-[10px] font-bold text-white drop-shadow">
          {Math.round(pct)}%
        </div>
      )}
    </div>
  );
}
