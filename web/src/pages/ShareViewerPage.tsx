import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Lock, Download, AlertTriangle, Sparkles } from 'lucide-react';
import { api } from '../api/client';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { PreviewPane } from '../components/preview/PreviewPane';
import { CenterLoader } from '../components/ui/Spinner';
import { toast } from '../stores/toast.store';
import { formatBytes } from '../lib/utils';

interface ShareInfo {
  file: { id: string; name: string; size: number; mimeType: string; kind: string; hasThumbnail: boolean; hasPoster: boolean };
  allowDownload: boolean;
  allowPreview: boolean;
  hasPassword: boolean;
  expiresAt: string | null;
  revoked: boolean;
  visitCount: number;
}

export function ShareViewerPage() {
  const { token = '' } = useParams<{ token: string }>();
  const [info, setInfo] = useState<ShareInfo | null>(null);
  const [password, setPassword] = useState('');
  const [passErr, setPassErr] = useState<string | null>(null);
  const [file, setFile] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = async (pw?: string) => {
    setLoading(true);
    setErr(null);
    try {
      const headers: Record<string, string> = {};
      if (pw) headers['x-share-password'] = pw;
      const r = await api.get<ShareInfo>(`/public/share/${token}`, undefined, headers);
      setInfo(r);
      if (r.allowPreview) {
        try {
          const f = await api.get<any>(`/public/share/${token}/file`, undefined, headers);
          setFile(f);
        } catch { /* ignore */ }
      }
    } catch (e: any) {
      if (e?.status === 401 && e?.code === 'PASSWORD_REQUIRED') {
        // need password
      } else if (e?.status === 401) {
        setPassErr('Неверный пароль');
      } else if (e?.status === 410) {
        setErr('Срок действия ссылки истёк');
      } else if (e?.status === 404) {
        setErr('Ссылка не найдена или отозвана');
      } else {
        setErr(e?.message ?? 'Ошибка');
      }
    }
    setLoading(false);
  };

  useEffect(() => { load(); }, [token]);

  if (loading) return <CenterLoader />;

  return (
    <div className="min-h-screen bg-gradient-to-br from-bg to-surface">
      <div className="mx-auto max-w-5xl p-4">
        <div className="glass-strong mb-4 flex items-center gap-2 rounded-xl border border-border p-3">
          <div className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent shadow-glow">
            <Sparkles className="size-4 text-white" />
          </div>
          <div className="flex-1 truncate text-sm font-semibold gradient-text">Кылымба</div>
          {info && <span className="text-xs text-text-dim">{info.visitCount} посещений</span>}
        </div>

        {err && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-6 text-center">
            <AlertTriangle className="mx-auto mb-2 size-10 text-red-400" />
            <div className="text-sm text-text">{err}</div>
          </div>
        )}

        {!err && info?.hasPassword && !file && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="glass-strong mx-auto mt-12 max-w-md rounded-2xl border border-border p-8 shadow-glass"
          >
            <Lock className="mx-auto mb-3 size-10 text-primary" />
            <h2 className="mb-1 text-center text-lg font-semibold">Защищено паролем</h2>
            <p className="mb-4 text-center text-sm text-text-muted">Введите пароль для доступа к файлу</p>
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Пароль"
              error={passErr ?? undefined}
              onKeyDown={(e) => e.key === 'Enter' && load(password)}
            />
            <Button variant="primary" glow className="mt-3 w-full" onClick={() => load(password)}>Открыть</Button>
          </motion.div>
        )}

        {info && !info.hasPassword && !file && info.allowPreview && (
          <CenterLoader label="Загружаю файл…" />
        )}

        {file && (
          <div className="rounded-xl border border-border bg-surface/30">
            <div className="flex items-center gap-3 border-b border-border p-3">
              <div className="flex-1">
                <div className="truncate text-base font-semibold">{file.name}</div>
                <div className="text-xs text-text-dim">{formatBytes(file.size)} · {file.mimeType}</div>
              </div>
              {info?.allowDownload && (
                <Button
                  variant="primary"
                  glow
                  leftIcon={<Download className="size-4" />}
                  onClick={async () => {
                    const r = await fetch(`/api/public/share/${token}/download`, { headers: password ? { 'x-share-password': password } : {} });
                    if (!r.ok) { toast.error('Не удалось скачать'); return; }
                    const blob = await r.blob();
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(blob);
                    a.download = file.name;
                    a.click();
                  }}
                >
                  Скачать
                </Button>
              )}
            </div>
            <div className="h-[70vh]">
              <PreviewPane file={file} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
