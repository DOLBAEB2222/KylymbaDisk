import { create } from 'zustand';

export type ToastKind = 'success' | 'error' | 'warning' | 'info';

export interface Toast {
  id: string;
  kind: ToastKind;
  title: string;
  message?: string;
  duration: number;
  createdAt: number;
}

interface ToastState {
  toasts: Toast[];
  push: (t: Omit<Toast, 'id' | 'createdAt' | 'duration'> & { duration?: number }) => string;
  dismiss: (id: string) => void;
  clear: () => void;
}

export const useToast = create<ToastState>((set) => ({
  toasts: [],
  push: (t) => {
    const id = crypto.randomUUID();
    const toast: Toast = {
      id,
      kind: t.kind,
      title: t.title,
      message: t.message,
      duration: t.duration ?? (t.kind === 'error' ? 6000 : 4000),
      createdAt: Date.now(),
    };
    set((s) => ({ toasts: [...s.toasts, toast] }));
    if (toast.duration > 0) {
      setTimeout(() => {
        set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) }));
      }, toast.duration);
    }
    return id;
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  clear: () => set({ toasts: [] }),
}));

export const toast = {
  success: (title: string, message?: string) => useToast.getState().push({ kind: 'success', title, message }),
  error: (title: string, message?: string) => useToast.getState().push({ kind: 'error', title, message }),
  warning: (title: string, message?: string) => useToast.getState().push({ kind: 'warning', title, message }),
  info: (title: string, message?: string) => useToast.getState().push({ kind: 'info', title, message }),
};
