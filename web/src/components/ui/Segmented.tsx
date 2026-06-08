import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface Option<T extends string | number> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  description?: string;
}

interface BaseProps<T extends string | number> {
  value: T;
  onChange: (v: T) => void;
  options: Option<T>[];
  className?: string;
  size?: 'sm' | 'md';
}

export function Segmented<T extends string | number>({ value, onChange, options, className, size = 'md' }: BaseProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState({ left: 0, width: 0 });

  useEffect(() => {
    const el = containerRef.current?.querySelector<HTMLButtonElement>(`button[data-value="${value}"]`);
    if (el && containerRef.current) {
      const c = containerRef.current.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      setIndicator({ left: b.left - c.left, width: b.width });
    }
  }, [value, options]);

  return (
    <div
      ref={containerRef}
      className={cn('relative inline-flex items-center gap-1 rounded-lg border border-border bg-surface-2 p-1', className)}
    >
      <motion.div
        className="absolute top-1 bottom-1 rounded-md bg-primary/20 shadow-glow-soft"
        animate={{ left: indicator.left, width: indicator.width }}
        transition={{ type: 'spring', stiffness: 400, damping: 30 }}
      />
      {options.map((o) => (
        <button
          key={String(o.value)}
          data-value={o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'relative z-10 inline-flex items-center gap-1.5 rounded-md font-medium transition-colors',
            size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3 text-sm',
            value === o.value ? 'text-text' : 'text-text-muted hover:text-text',
          )}
        >
          {value === o.value && <Check className="size-3" />}
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export interface SelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value' | 'size'> {
  value: string | number;
  onChange: (v: string) => void;
  options: Option<string | number>[];
  placeholder?: string;
  size?: 'sm' | 'md' | 'lg';
}

export function Select({ value, onChange, options, className, size = 'md', ...rest }: SelectProps) {
  const sizes = { sm: 'h-8 text-xs', md: 'h-10 text-sm', lg: 'h-12 text-base' };
  return (
    <select
      value={value}
      onChange={(e: ChangeEvent<HTMLSelectElement>) => onChange(e.target.value)}
      className={cn(
        'w-full appearance-none rounded-lg border border-border bg-surface-2 px-3 pr-8 text-text',
        'transition-all focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-primary/20',
        'bg-[url("data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%239ca3af%22 stroke-width=%222%22%3E%3Cpolyline points=%226 9 12 15 18 9%22/%3E%3C/svg%3E")] bg-[right_0.65rem_center] bg-no-repeat',
        sizes[size],
        className,
      )}
      {...rest}
    >
      {options.map((o) => (
        <option key={String(o.value)} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
