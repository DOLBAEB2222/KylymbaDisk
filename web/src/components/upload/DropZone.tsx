import { useCallback, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Upload } from 'lucide-react';
import { useUpload } from '../../stores/upload.store';

export function DropZone() {
  const [active, setActive] = useState(false);
  const add = useUpload((s) => s.add);

  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer.types.includes('Files')) setActive(true);
  }, []);

  const onDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget === e.target) setActive(false);
  }, []);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setActive(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) add(files);
  }, [add]);

  return (
    <div onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop} className="contents">
      <AnimatePresence>
        {active && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none fixed inset-4 z-50 flex items-center justify-center rounded-3xl border-2 border-dashed border-primary bg-primary/10 backdrop-blur-sm"
          >
            <motion.div
              animate={{ scale: [1, 1.05, 1] }}
              transition={{ duration: 1.5, repeat: Infinity }}
              className="flex flex-col items-center gap-4"
            >
              <div className="flex size-20 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-accent shadow-glow">
                <Upload className="size-10 text-white" />
              </div>
              <div className="text-2xl font-bold gradient-text">Бросайте файлы сюда</div>
              <div className="text-sm text-text-muted">Загрузка начнётся автоматически</div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
