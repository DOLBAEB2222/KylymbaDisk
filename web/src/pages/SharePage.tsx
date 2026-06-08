import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Share2, Copy, QrCode, Trash2, Eye, Download as DownloadIcon, Link2, Calendar, Check } from 'lucide-react';
import QRCode from 'qrcode';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Toggle } from '../components/ui/Toggle';
import { Segmented } from '../components/ui/Segmented';
import { Spinner, CenterLoader } from '../components/ui/Spinner';
import { Modal } from '../components/ui/Modal';
import { toast } from '../stores/toast.store';
import { files as filesApi } from '../api/client';
import { api } from '../api/client';
import { formatRelative, formatDate } from '../lib/utils';

export function SharePage() {
  const { fileId = '' } = useParams<{ fileId: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: file } = useQuery({ queryKey: ['file', fileId], queryFn: () => filesApi.get(fileId), enabled: !!fileId });
  const { data: shares, isLoading } = useQuery({ queryKey: ['shares', fileId], queryFn: () => api.get<any[]>(`/files/${fileId}/shares`) });
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<{ allowDownload: boolean; allowPreview: boolean; password: string; expiresAt: string }>({
    allowDownload: true, allowPreview: true, password: '', expiresAt: '',
  });

  const create = async () => {
    setCreating(true);
    try {
      await api.post(`/files/${fileId}/shares`, draft);
      qc.invalidateQueries({ queryKey: ['shares', fileId] });
      toast.success('Ссылка создана');
    } catch (e: any) {
      toast.error('Ошибка', e?.message);
    }
    setCreating(false);
  };

  const revoke = async (id: string) => {
    if (!confirm('Отозвать ссылку?')) return;
    await api.delete(`/shares/${id}`);
    qc.invalidateQueries({ queryKey: ['shares', fileId] });
    toast.success('Ссылка отозвана');
  };

  if (!file) return <CenterLoader />;

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>←</Button>
        <Share2 className="size-5 text-primary" />
        <h1 className="text-xl font-semibold">Поделиться</h1>
      </div>

      <div className="rounded-xl border border-border bg-surface/50 p-4">
        <div className="text-sm text-text-muted">Файл</div>
        <div className="mt-1 truncate font-mono text-text">{file.name}</div>
        <div className="mt-0.5 text-xs text-text-dim">{(file.size / 1024).toFixed(1)} КБ · {file.mimeType}</div>
      </div>

      <div className="rounded-xl border border-border bg-surface/50 p-4">
        <div className="mb-3 text-sm font-semibold">Создать новую ссылку</div>
        <div className="space-y-3">
          <Row label="Разрешить скачивание">
            <Toggle checked={draft.allowDownload} onChange={(v) => setDraft({ ...draft, allowDownload: v })} />
          </Row>
          <Row label="Разрешить предпросмотр">
            <Toggle checked={draft.allowPreview} onChange={(v) => setDraft({ ...draft, allowPreview: v })} />
          </Row>
          <Input
            label="Пароль (опционально)"
            value={draft.password}
            onChange={(e) => setDraft({ ...draft, password: e.target.value })}
            placeholder="Без пароля"
          />
          <div>
            <div className="mb-1.5 text-xs text-text-muted">Срок действия</div>
            <Segmented
              value={draft.expiresAt || 'never'}
              onChange={(v) => setDraft({ ...draft, expiresAt: v === 'never' ? '' : (v as string) })}
              options={[
                { value: 'never', label: 'Навсегда' },
                { value: '1h', label: '1 час' },
                { value: '24h', label: '24 часа' },
                { value: '7d', label: '7 дней' },
                { value: '30d', label: '30 дней' },
              ]}
            />
          </div>
          <Button variant="primary" glow onClick={create} loading={creating}>Создать ссылку</Button>
        </div>
      </div>

      <div className="space-y-2">
        <div className="text-sm font-semibold">Существующие ссылки</div>
        {isLoading ? <CenterLoader /> : !shares || shares.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-surface/30 p-6 text-center text-sm text-text-dim">
            Ссылок пока нет
          </div>
        ) : (
          shares.map((s) => <ShareCard key={s.id} share={s} onRevoke={() => revoke(s.id)} />)
        )}
      </div>
    </div>
  );
}

function ShareCard({ share, onRevoke }: { share: any; onRevoke: () => void }) {
  const [qrOpen, setQrOpen] = useState(false);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const url = `${location.origin}/s/${share.token}`;
  useEffect(() => {
    QRCode.toDataURL(url, { width: 320, margin: 1, color: { dark: '#a855f7', light: '#00000000' } })
      .then(setQrUrl)
      .catch(() => {});
  }, [url]);

  const copy = async () => {
    await navigator.clipboard.writeText(url);
    toast.success('Скопировано');
  };

  return (
    <div className="rounded-xl border border-border bg-surface/50 p-4">
      <div className="mb-2 flex items-center gap-2 text-xs">
        <Link2 className="size-3.5 text-text-dim" />
        <span className="font-mono text-text-muted">{share.token.slice(0, 16)}…</span>
        {share.passwordHash && <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">с паролем</span>}
        <span className="ml-auto text-text-dim">{share.visitCount} посещений</span>
      </div>
      <div className="mb-2 flex items-center gap-2 rounded-md border border-border bg-surface-2/50 p-2 text-xs">
        <span className="flex-1 truncate font-mono text-text">{url}</span>
        <Button size="sm" variant="ghost" onClick={() => setQrOpen(true)} leftIcon={<QrCode className="size-3.5" />}>QR</Button>
        <Button size="sm" variant="ghost" onClick={copy} leftIcon={<Copy className="size-3.5" />}>Копировать</Button>
      </div>
      <div className="flex items-center gap-3 text-[10px] text-text-dim">
        {share.expiresAt && <span>Истекает {formatDate(share.expiresAt)}</span>}
        {!share.expiresAt && <span>Без срока</span>}
        {share.allowDownload && <span className="flex items-center gap-1"><DownloadIcon className="size-3" /> скачивание</span>}
        {share.allowPreview && <span className="flex items-center gap-1"><Eye className="size-3" /> просмотр</span>}
        <div className="ml-auto">
          <Button size="sm" variant="danger" onClick={onRevoke} leftIcon={<Trash2 className="size-3.5" />}>Отозвать</Button>
        </div>
      </div>
      <Modal open={qrOpen} onClose={() => setQrOpen(false)} title="QR-код">
        <div className="flex flex-col items-center gap-3">
          {qrUrl ? (
            <img src={qrUrl} alt="QR" className="size-64 rounded-lg bg-white p-2" />
          ) : <Spinner size={48} />}
          <code className="rounded bg-surface-3 px-2 py-1 font-mono text-xs">{url}</code>
          <Button variant="primary" onClick={copy} leftIcon={<Copy className="size-4" />}>Копировать</Button>
        </div>
      </Modal>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="text-sm text-text-muted">{label}</div>
      <div>{children}</div>
    </div>
  );
}
