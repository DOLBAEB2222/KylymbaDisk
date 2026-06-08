import { create } from 'zustand';
import { persist } from 'zustand/middleware';

type Theme = 'violet' | 'ruby' | 'sapphire' | 'emerald' | 'amber' | 'rose';

interface UIState {
  theme: Theme;
  view: 'grid' | 'list';
  showNsfw: boolean;
  sidebarCollapsed: boolean;
  cmdOpen: boolean;
  setTheme: (t: Theme) => void;
  setView: (v: 'grid' | 'list') => void;
  toggleNsfw: () => void;
  toggleSidebar: () => void;
  setCmdOpen: (b: boolean) => void;
}

export const useUI = create<UIState>()(
  persist(
    (set) => ({
      theme: 'violet',
      view: 'list',
      showNsfw: false,
      sidebarCollapsed: false,
      cmdOpen: false,
      setTheme: (theme) => set({ theme }),
      setView: (view) => set({ view }),
      toggleNsfw: () => set((s) => ({ showNsfw: !s.showNsfw })),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setCmdOpen: (cmdOpen) => set({ cmdOpen }),
    }),
    { name: 'kylymba-ui' },
  ),
);
