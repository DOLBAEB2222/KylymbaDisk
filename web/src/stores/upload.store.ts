import { create } from 'zustand';

export type UploadStatus = 'queued' | 'hashing' | 'uploading' | 'processing' | 'done' | 'error' | 'cancelled' | 'paused';

export interface UploadItem {
  id: string;
  file: File;
  name: string;
  size: number;
  uploaded: number;
  status: UploadStatus;
  error?: string;
  uploadId?: string;
  speed: number;
  eta: number;
  startedAt: number;
  paused: boolean;
  fileId?: string;
  deduplicated?: boolean;
}

interface UploadState {
  items: UploadItem[];
  add: (files: File[] | File) => void;
  remove: (id: string) => void;
  cancel: (id: string) => Promise<void>;
  pause: (id: string) => void;
  resume: (id: string) => void;
  clearDone: () => void;
  setItem: (id: string, patch: Partial<UploadItem>) => void;
  progress: (id: string, uploaded: number, speed: number) => void;
}

export const useUpload = create<UploadState>((set, get) => ({
  items: [],
  add: (files) => {
    const arr = Array.isArray(files) ? files : [files];
    const newItems: UploadItem[] = arr.map((f) => ({
      id: crypto.randomUUID(),
      file: f,
      name: f.name,
      size: f.size,
      uploaded: 0,
      status: 'queued',
      speed: 0,
      eta: 0,
      startedAt: Date.now(),
      paused: false,
    }));
    set((s) => ({ items: [...s.items, ...newItems] }));
  },
  remove: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
  cancel: async (id) => {
    const item = get().items.find((i) => i.id === id);
    if (item?.uploadId) {
      try {
        await fetch(`/api/upload/${item.uploadId}`, { method: 'DELETE', credentials: 'include' });
      } catch {
        // ignore
      }
    }
    set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, status: 'cancelled' as UploadStatus } : i)) }));
  },
  pause: (id) => set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, paused: true, status: 'paused' as UploadStatus } : i)) })),
  resume: (id) => set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, paused: false, status: 'uploading' as UploadStatus } : i)) })),
  clearDone: () => set((s) => ({ items: s.items.filter((i) => i.status !== 'done' && i.status !== 'cancelled' && i.status !== 'error') })),
  setItem: (id, patch) => set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) })),
  progress: (id, uploaded, speed) => {
    const item = get().items.find((i) => i.id === id);
    if (!item) return;
    const remaining = item.size - uploaded;
    const eta = speed > 0 ? remaining / speed : 0;
    set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, uploaded, speed, eta } : i)) }));
  },
}));
