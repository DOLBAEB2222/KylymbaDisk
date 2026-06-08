import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, X, Copy } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface ToggleProps {
  checked: boolean;
  onChange: (b: boolean) => void;
  label?: React.ReactNode;
  description?: React.ReactNode;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

export function Toggle({ checked, onChange, label, description, disabled, size = 'md', className }: ToggleProps) {
  const dims = size === 'sm' ? { w: 32, h: 18, k: 14 } : { w: 40, h: 22, k: 16 };
  return (
    <label className={cn('flex items-center gap-3', disabled && 'cursor-not-allowed opacity-50', className)}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex shrink-0 cursor-pointer items-center rounded-full transition-colors',
          checked ? 'bg-primary' : 'bg-surface-3',
        )}
        style={{ width: dims.w, height: dims.h }}
      >
        <motion.span
          className="absolute rounded-full bg-white shadow-md"
          animate={{ left: checked ? dims.w - dims.k - 3 : 3 }}
          transition={{ type: 'spring', stiffness: 500, damping: 30 }}
          style={{ width: dims.k, height: dims.k }}
        />
      </button>
      {(label || description) && (
        <div className="flex flex-col">
          {label && <div className="text-sm font-medium text-text">{label}</div>}
          {description && <div className="text-xs text-text-muted">{description}</div>}
        </div>
      )}
    </label>
  );
}

export function CopyButton({ value, className }: { value: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch { /* ignore */ }
      }}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-2 px-2.5 py-1.5 text-xs text-text-muted transition-all hover:border-primary/50 hover:text-text',
        className,
      )}
    >
      <AnimatePresence mode="wait">
        {copied ? (
          <motion.span key="ok" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} className="flex items-center gap-1.5 text-emerald-400">
            <Check className="size-3" /> Скопировано
          </motion.span>
        ) : (
          <motion.span key="copy" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} className="flex items-center gap-1.5">
            <Copy className="size-3" /> Копировать
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );
}
