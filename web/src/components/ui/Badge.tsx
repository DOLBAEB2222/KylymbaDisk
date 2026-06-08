import { cn } from '../../lib/utils';

export interface BadgeProps {
  children: React.ReactNode;
  variant?: 'default' | 'primary' | 'accent' | 'success' | 'warning' | 'info' | 'nsfw';
  className?: string;
  size?: 'sm' | 'md';
}

const VARIANTS = {
  default: 'bg-surface-3 text-text-muted border-border',
  primary: 'bg-primary/20 text-primary border-primary/40',
  accent: 'bg-accent/20 text-accent border-accent/40',
  success: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  warning: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  info: 'bg-blue-500/15 text-blue-300 border-blue-500/40',
  nsfw: 'bg-red-500/20 text-red-300 border-red-500/40 animate-pulse',
} as const;

export function Badge({ children, variant = 'default', className, size = 'sm' }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md border font-medium',
        size === 'sm' ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-xs',
        VARIANTS[variant],
        className,
      )}
    >
      {children}
    </span>
  );
}
