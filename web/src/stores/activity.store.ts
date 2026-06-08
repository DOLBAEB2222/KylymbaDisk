import { create } from 'zustand';
import type { ActivityEntry } from '@kylymba/shared';

interface ActivityState {
  entries: ActivityEntry[];
  unread: number;
  push: (e: ActivityEntry) => void;
  setAll: (e: ActivityEntry[]) => void;
  clear: () => void;
  markRead: () => void;
}

export const useActivity = create<ActivityState>((set) => ({
  entries: [],
  unread: 0,
  push: (e) =>
    set((s) => ({
      entries: [e, ...s.entries].slice(0, 200),
      unread: s.unread + 1,
    })),
  setAll: (e) => set({ entries: e.slice(0, 200), unread: 0 }),
  clear: () => set({ entries: [], unread: 0 }),
  markRead: () => set({ unread: 0 }),
}));
