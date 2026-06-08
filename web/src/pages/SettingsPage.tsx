import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { KeyRound, Shield, Monitor, Trash2, Sun, Moon, Activity, Eye } from 'lucide-react';
import { auth, settings as settingsApi } from '../api/client';
import { useAuth } from '../stores/auth.store';
import { useUI } from '../stores/ui.store';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Toggle, CopyButton } from '../components/ui/Toggle';
import { toast } from '../stores/toast.store';
import { CenterLoader } from '../components/ui/Spinner';
import { formatRelative } from '../lib/utils';
import QRCode from 'qrcode';
import { useEffect } from 'react';

export function SettingsPage() {
  const user = useAuth((s) => s.user);
  if (!user) return null;
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      <h1 className="text-2xl font-bold">Настройки</h1>
      <PasswordCard />
      <TwoFactorCard enabled={user.totpEnabled} />
      <SessionsCard />
      <UiCard />
    </div>
  );
}

function PasswordCard() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!current || !next) return;
    if (next.length < 8) {
      toast.error('Пароль должен быть минимум 8 символов');
      return;
    }
    setBusy(true);
    try {
      await auth.changePassword(current, next);
      setOpen(false);
      setCurrent(''); setNext('');
      toast.success('Пароль изменён');
    } catch (e: any) {
      toast.error('Ошибка', e?.message);
    }
    setBusy(false);
  };

  return (
    <Card icon={<KeyRound className="size-4" />} title="Пароль">
      <Button variant="secondary" onClick={() => setOpen(true)}>Сменить пароль</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Сменить пароль"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Отмена</Button>
            <Button variant="primary" onClick={submit} loading={busy}>Сменить</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="Текущий пароль" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoFocus />
          <Input label="Новый пароль" type="password" value={next} onChange={(e) => setNext(e.target.value)} hint="Минимум 8 символов" />
        </div>
      </Modal>
    </Card>
  );
}

function TwoFactorCard({ enabled }: { enabled: boolean }) {
  const qc = useQueryClient();
  const setUser = useAuth((s) => s.setUser);
  const me = useQuery({ queryKey: ['me'], queryFn: auth.me, refetchInterval: 60000 });
  const [setup, setSetup] = useState<{ secret: string; otpauth: string; qrDataUrl: string } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const beginSetup = async () => {
    try {
      const r = await auth.setup2fa();
      setSetup(r);
      setCode('');
    } catch (e: any) {
      toast.error('Ошибка', e?.message);
    }
  };

  const enable = async () => {
    if (!setup || code.length !== 6) return;
    setBusy(true);
    try {
      await auth.enable2fa(setup.secret, code);
      setSetup(null);
      setCode('');
      const r = await auth.me();
      setUser(r.user);
      qc.invalidateQueries({ queryKey: ['me'] });
      toast.success('2FA включена');
    } catch (e: any) {
      toast.error('Неверный код', e?.message);
    }
    setBusy(false);
  };

  const disable = async () => {
    const c = prompt('Введите код из приложения, чтобы отключить 2FA:');
    if (!c) return;
    try {
      await auth.disable2fa(c);
      const r = await auth.me();
      setUser(r.user);
      toast.success('2FA выключена');
    } catch (e: any) {
      toast.error('Ошибка', e?.message);
    }
  };

  return (
    <Card icon={<Shield className="size-4" />} title="Двухфакторная аутентификация" right={
      enabled ? <Badge variant="success" >Включена</Badge> : <Badge>Отключена</Badge>
    }>
      {enabled ? (
        <Button variant="danger" onClick={disable}>Выключить 2FA</Button>
      ) : setup ? (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <img src={setup.qrDataUrl} alt="QR" className="size-32 rounded-lg border border-border bg-white p-1" />
            <div className="text-xs">
              <div className="text-text-muted">Или введите секрет вручную:</div>
              <div className="mt-1 flex items-center gap-1">
                <code className="rounded bg-surface-3 px-2 py-1 font-mono text-text">{setup.secret}</code>
                <CopyButton value={setup.secret} />
              </div>
            </div>
          </div>
          <Input label="Код из приложения" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" maxLength={6} placeholder="000000" />
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setSetup(null)}>Отмена</Button>
            <Button variant="primary" onClick={enable} loading={busy} disabled={code.length !== 6}>Включить</Button>
          </div>
        </div>
      ) : (
        <Button variant="primary" onClick={beginSetup} glow>Включить 2FA</Button>
      )}
    </Card>
  );
}

function SessionsCard() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['sessions'], queryFn: auth.listSessions });
  if (isLoading) return <CenterLoader />;
  return (
    <Card icon={<Monitor className="size-4" />} title="Активные сессии">
      <div className="space-y-1.5">
        {data?.sessions.map((s: any) => (
          <div key={s.id} className="flex items-center gap-3 rounded-lg border border-border bg-surface-2/40 p-2.5 text-xs">
            <Monitor className="size-4 text-text-muted" />
            <div className="flex-1">
              <div className="text-text">{s.userAgent?.slice(0, 50) ?? 'Неизвестно'}</div>
              <div className="text-text-dim">{s.ip ?? '—'} · до {formatRelative(s.expiresAt)}</div>
            </div>
            {s.current ? <Badge variant="primary">Текущая</Badge> : (
              <Button size="sm" variant="danger" onClick={async () => {
                await auth.revokeSession(s.id);
                qc.invalidateQueries({ queryKey: ['sessions'] });
                toast.success('Отозвана');
              }}>Отозвать</Button>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}

function UiCard() {
  const showNsfw = useUI((s) => s.showNsfw);
  const toggleNsfw = useUI((s) => s.toggleNsfw);
  const view = useUI((s) => s.view);
  const setView = useUI((s) => s.setView);
  return (
    <Card icon={<Eye className="size-4" />} title="Интерфейс">
      <div className="space-y-3 text-sm">
        <Row label="Вид по умолчанию">
          <div className="flex gap-1 rounded-md border border-border p-0.5">
            {(['list', 'grid'] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`rounded px-3 py-1 text-xs ${view === v ? 'bg-primary/20 text-text' : 'text-text-muted hover:text-text'}`}
              >
                {v === 'list' ? 'Список' : 'Сетка'}
              </button>
            ))}
          </div>
        </Row>
        <Row label="Показывать NSFW превью">
          <Toggle checked={showNsfw} onChange={toggleNsfw} />
        </Row>
      </div>
    </Card>
  );
}

function Card({ icon, title, children, right }: { icon: React.ReactNode; title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-surface/50 p-4">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
        {icon} {title}
        <div className="ml-auto">{right}</div>
      </div>
      {children}
    </div>
  );
}
function Badge({ children, variant }: { children: React.ReactNode; variant?: 'default' | 'success' | 'primary' }) {
  return <span className={`rounded px-1.5 py-0.5 text-[10px] ${variant === 'success' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-surface-3 text-text-muted'}`}>{children}</span>;
}
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="text-sm text-text-muted">{label}</div>
      <div>{children}</div>
    </div>
  );
}
