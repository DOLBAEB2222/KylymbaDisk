import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '../../lib/utils';

export interface DropdownProps {
  trigger: ReactNode;
  children: (close: () => void) => ReactNode;
  align?: 'left' | 'right';
  className?: string;
}

export function Dropdown({ trigger, children, align = 'right', className }: DropdownProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative inline-block">
      <div onClick={() => setOpen((o) => !o)}>{trigger}</div>
      {open && (
        <div
          className={cn(
            'glass-strong absolute top-full z-30 mt-2 min-w-[200px] overflow-hidden rounded-xl border border-border py-1 shadow-glass',
            'animate-scale-in',
            align === 'right' ? 'right-0' : 'left-0',
            className,
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export interface MenuItemProps {
  onClick?: () => void;
  icon?: ReactNode;
  children: ReactNode;
  variant?: 'default' | 'danger' | 'accent';
  disabled?: boolean;
  shortcut?: string;
  right?: ReactNode;
}

export function MenuItem({ onClick, icon, children, variant = 'default', disabled, shortcut, right }: MenuItemProps) {
  const colors = {
    default: 'text-text hover:bg-surface-3',
    danger: 'text-red-400 hover:bg-red-500/15',
    accent: 'text-accent hover:bg-accent/15',
  };
  return (
    <button
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      className={cn(
        'flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors',
        colors[variant],
        disabled && 'cursor-not-allowed opacity-50',
      )}
    >
      {icon && <span className="size-4 shrink-0">{icon}</span>}
      <span className="flex-1">{children}</span>
      {shortcut && <span className="text-[10px] text-text-dim">{shortcut}</span>}
      {right}
    </button>
  );
}

export function MenuSeparator() {
  return <div className="my-1 h-px bg-border" />;
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-dim">{children}</div>;
}
