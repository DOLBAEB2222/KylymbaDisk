import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '../../lib/utils';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, hint, leftIcon, rightIcon, className, id, ...rest },
  ref,
) {
  const inputId = id ?? rest.name ?? Math.random().toString(36).slice(2, 9);
  return (
    <div className="flex w-full flex-col gap-1.5">
      {label && (
        <label htmlFor={inputId} className="text-xs font-medium text-text-muted">
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        {leftIcon && <div className="pointer-events-none absolute left-3 text-text-dim">{leftIcon}</div>}
        <input
          ref={ref}
          id={inputId}
          className={cn(
            'h-10 w-full rounded-lg border border-border bg-surface-2 px-3 text-sm text-text placeholder:text-text-dim',
            'transition-all focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-primary/20',
            'disabled:cursor-not-allowed disabled:opacity-50',
            leftIcon && 'pl-10',
            rightIcon && 'pr-10',
            error && 'border-red-500/60 focus:border-red-500 focus:ring-red-500/20',
            className,
          )}
          {...rest}
        />
        {rightIcon && <div className="absolute right-3 text-text-dim">{rightIcon}</div>}
      </div>
      {error && <div className="text-xs text-red-400">{error}</div>}
      {hint && !error && <div className="text-xs text-text-dim">{hint}</div>}
    </div>
  );
});
