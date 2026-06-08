import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, XCircle, AlertTriangle, Info, X } from 'lucide-react';
import { useToast, type Toast, type ToastKind } from '../../stores/toast.store';
import { cn } from '../../lib/utils';

const ICONS: Record<ToastKind, typeof CheckCircle2> = {
  success: CheckCircle2,
  error: XCircle,
  warning: AlertTriangle,
  info: Info,
};

const COLORS: Record<ToastKind, string> = {
  success: 'text-emerald-400 border-emerald-500/40 shadow-[0_0_24px_rgba(34,197,94,0.25)]',
  error: 'text-red-400 border-red-500/40 shadow-[0_0_24px_rgba(239,68,68,0.35)]',
  warning: 'text-amber-400 border-amber-500/40 shadow-[0_0_24px_rgba(245,158,11,0.3)]',
  info: 'text-violet-400 border-violet-500/40 shadow-[0_0_24px_rgba(168,85,247,0.3)]',
};

function ToastItem({ t }: { t: Toast }) {
  const dismiss = useToast((s) => s.dismiss);
  const Icon = ICONS[t.kind];
  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: 100, scale: 0.95 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{ opacity: 0, x: 100, scale: 0.95 }}
      transition={{ type: 'spring', stiffness: 280, damping: 26 }}
      className={cn(
        'glass-strong pointer-events-auto flex min-w-[300px] max-w-md items-start gap-3 rounded-xl border p-4',
        COLORS[t.kind],
      )}
    >
      <Icon className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-text">{t.title}</div>
        {t.message && <div className="mt-1 text-xs leading-relaxed text-text-muted">{t.message}</div>}
      </div>
      <button
        onClick={() => dismiss(t.id)}
        className="text-text-dim transition-colors hover:text-text"
        aria-label="Закрыть"
      >
        <X className="size-4" />
      </button>
    </motion.div>
  );
}

export function ToastContainer() {
  const toasts = useToast((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed right-4 top-4 z-[100] flex w-full max-w-md flex-col gap-2">
      <AnimatePresence>
        {toasts.map((t) => (
          <ToastItem key={t.id} t={t} />
        ))}
      </AnimatePresence>
    </div>
  );
}
