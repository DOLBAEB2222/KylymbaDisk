import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { UploadPanel } from '../upload/UploadPanel';
import { DropZone } from '../upload/DropZone';
import { CommandPalette } from './CommandPalette';
import { WsBridge } from './WsBridge';
import { useUI } from '../../stores/ui.store';

export function AppShell() {
  const location = useLocation();
  const cmdOpen = useUI((s) => s.cmdOpen);
  const setCmdOpen = useUI((s) => s.setCmdOpen);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setCmdOpen(!cmdOpen);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [cmdOpen, setCmdOpen]);

  return (
    <div className="flex h-screen w-screen overflow-hidden">
      <WsBridge />
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <main className="relative min-h-0 flex-1 overflow-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="h-full"
            >
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
      <UploadPanel />
      <DropZone />
      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </div>
  );
}
