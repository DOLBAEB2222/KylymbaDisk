import { create } from 'zustand';
import type { FileEntry } from '@kylymba/shared';

interface SelectionState {
  selectedIds: Set<string>;
  lastSelectedId: string | null;
  toggle: (id: string) => void;
  selectOnly: (id: string) => void;
  selectMany: (ids: string[]) => void;
  clear: () => void;
  setLast: (id: string | null) => void;
  isSelected: (id: string) => boolean;
  count: () => number;
}

export const useSelection = create<SelectionState>((set, get) => ({
  selectedIds: new Set(),
  lastSelectedId: null,
  toggle: (id) =>
    set((s) => {
      const next = new Set(s.selectedIds);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { selectedIds: next, lastSelectedId: id };
    }),
  selectOnly: (id) => set({ selectedIds: new Set([id]), lastSelectedId: id }),
  selectMany: (ids) => set({ selectedIds: new Set(ids), lastSelectedId: ids[ids.length - 1] ?? null }),
  clear: () => set({ selectedIds: new Set(), lastSelectedId: null }),
  setLast: (id) => set({ lastSelectedId: id }),
  isSelected: (id) => get().selectedIds.has(id),
  count: () => get().selectedIds.size,
}));
