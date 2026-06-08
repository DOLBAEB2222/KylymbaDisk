import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Users, Shield, AlertTriangle, Globe, Settings as SettingsIcon, FileText, Activity, Database } from 'lucide-react';
import { admin } from '../api/client';
import { CenterLoader } from '../components/ui/Spinner';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Toggle, CopyButton } from '../components/ui/Toggle';
import { Segmented } from '../components/ui/Segmented';
import { toast } from '../stores/toast.store';
import { formatRelative, formatDate } from '../lib/utils';
import type { AppSettings } from '@kylymba/shared';

export function AdminPage() {
  const [tab, setTab] = useState<'users' | 'settings' | 'audit'>('users');
  return (
    <div className="flex h-full flex-col">
      <div className="glass sticky top-0 z-10 flex items-center gap-3 border-b border-border px-6 py-3">
        <Shield className="size-5 text-primary" />
        <h1 className="text-lg font-semibold">Админ-панель</h1>
        <div className="ml-auto">
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: 'users', label: 'Пользователи' },
              { value: 'settings', label: 'Настройки' },
              { value: 'audit', label: 'Аудит' },
            ]}
          />
        </div>
      </div>
      <div className="flex-1 overflow-auto p-6">
        {tab === 'users' && <UsersTab />}
        {tab === 'settings' && <SettingsTab />}
        {tab === 'audit' && <AuditTab />}
      </div>
    </div>
  );
}

function UsersTab() {
  const qc = useQueryClient();
  const { data: users, isLoading } = useQuery({ queryKey: ['admin-users'], queryFn: admin.listUsers });
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ username: '', password: '', displayName: '', role: 'user' as 'admin' | 'user' });

  if (isLoading) return <CenterLoader />;

  const create = async () => {
    if (!form.username || !form.password) return;
    try {
      await admin.createUser(form);
      setForm({ username: '', password: '', displayName: '', role: 'user' });
      setCreating(false);
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      toast.success('Пользователь создан');
    } catch (e: any) {
      toast.error('Ошибка', e?.message);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex items-center justify-between">
        <div className="text-sm text-text-muted">{users?.length ?? 0} пользователей</div>
        <Button variant="primary" size="sm" glow onClick={() => setCreating(true)} leftIcon={<Users className="size-4" />}>
          Новый пользователь
        </Button>
      </div>
      <div className="space-y-2">
        {users?.map((u) => (
          <div key={u.id} className="flex items-center gap-3 rounded-lg border border-border bg-surface/50 p-3">
            <div className="flex size-9 items-center justify-center rounded-full bg-gradient-to-br from-primary/40 to-accent/40 text-sm font-bold">
              {u.displayName?.slice(0, 1).toUpperCase() ?? '?'}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-sm">
                <span className="font-medium text-text">{u.displayName}</span>
                {u.role === 'admin' && <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">ADMIN</span>}
                {u.totpEnabled && <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">2FA</span>}
                {!u.isActive && <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] text-red-300">DISABLED</span>}
              </div>
              <div className="text-xs text-text-dim">@{u.username} · создан {formatDate(u.createdAt)} · вход {formatRelative(u.lastLoginAt)}</div>
            </div>
            <Button
              size="sm"
              variant={u.isActive ? 'danger' : 'primary'}
              onClick={async () => {
                await admin.updateUser(u.id, { isActive: !u.isActive });
                qc.invalidateQueries({ queryKey: ['admin-users'] });
                toast.success(u.isActive ? 'Заблокирован' : 'Разблокирован');
              }}
            >
              {u.isActive ? 'Заблокировать' : 'Разблокировать'}
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={async () => {
                if (!confirm(`Удалить ${u.username}?`)) return;
                await admin.deleteUser(u.id);
                qc.invalidateQueries({ queryKey: ['admin-users'] });
              }}
            >
              Удалить
            </Button>
          </div>
        ))}
      </div>

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="Новый пользователь"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreating(false)}>Отмена</Button>
            <Button variant="primary" onClick={create}>Создать</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="Имя пользователя" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} autoFocus />
          <Input label="Пароль" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <Input label="Отображаемое имя" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
          <div>
            <div className="mb-1.5 text-xs text-text-muted">Роль</div>
            <Segmented
              value={form.role}
              onChange={(v) => setForm({ ...form, role: v as any })}
              options={[
                { value: 'user', label: 'Пользователь' },
                { value: 'admin', label: 'Администратор' },
              ]}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}

function SettingsTab() {
  const qc = useQueryClient();
  const { data: s, isLoading } = useQuery({ queryKey: ['admin-settings'], queryFn: admin.getSettings });
  const [draft, setDraft] = useState<Partial<AppSettings>>({});
  if (isLoading || !s) return <CenterLoader />;
  const merged = { ...s, ...draft };

  const save = async () => {
    try {
      await admin.updateSettings(draft);
      qc.invalidateQueries({ queryKey: ['admin-settings'] });
      setDraft({});
      toast.success('Сохранено');
    } catch { /* ignore */ }
  };

  const set = (k: keyof AppSettings, v: any) => setDraft({ ...draft, [k]: v });

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Section title="Основные">
        <Row label="Название сайта">
          <Input value={merged.siteName ?? ''} onChange={(e) => set('siteName', e.target.value)} />
        </Row>
        <Row label="Описание">
          <Input value={merged.siteDescription ?? ''} onChange={(e) => set('siteDescription', e.target.value)} />
        </Row>
        <Row label="Цвет акцента">
          <Input value={merged.accentColor ?? '#A855F7'} onChange={(e) => set('accentColor', e.target.value)} />
        </Row>
      </Section>
      <Section title="Безопасность">
        <Row label="Разрешить регистрацию">
          <Toggle checked={merged.allowRegistration ?? false} onChange={(v) => set('allowRegistration', v)} />
        </Row>
        <Row label="Режим обслуживания">
          <Toggle checked={merged.maintenanceMode ?? false} onChange={(v) => set('maintenanceMode', v)} />
        </Row>
        <Row label="NSFW блюр по умолчанию">
          <Toggle checked={merged.nsfwBlurByDefault ?? true} onChange={(v) => set('nsfwBlurByDefault', v)} />
        </Row>
      </Section>
      <Section title="Лимиты">
        <Row label="Макс. размер файла (МБ)">
          <Input type="number" value={Math.round((merged.maxFileSize ?? 0) / (1024 * 1024))} onChange={(e) => set('maxFileSize', Math.max(0, Number(e.target.value)) * 1024 * 1024)} />
        </Row>
        <Row label="Квота диска (ГБ, 0 = без лимита)">
          <Input type="number" value={merged.totalQuotaBytes ? Math.round(merged.totalQuotaBytes / (1024 * 1024 * 1024)) : 0} onChange={(e) => set('totalQuotaBytes', Math.max(0, Number(e.target.value)) * 1024 * 1024 * 1024 || null)} />
        </Row>
      </Section>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => setDraft({})}>Сбросить</Button>
        <Button variant="primary" glow onClick={save}>Сохранить</Button>
      </div>
    </div>
  );
}

function AuditTab() {
  const { data, isLoading } = useQuery({ queryKey: ['audit'], queryFn: () => admin.loginAttempts(200) });
  if (isLoading) return <CenterLoader />;
  return (
    <div className="mx-auto max-w-4xl">
      <div className="space-y-1">
        {data?.map((a) => (
          <div key={a.id} className={`flex items-center gap-3 rounded-lg border p-2.5 text-xs ${a.success ? 'border-border bg-surface/50' : 'border-red-500/30 bg-red-500/5'}`}>
            <span className="font-mono text-text-dim">{formatDate(a.createdAt)}</span>
            <span className="font-medium text-text">{a.username}</span>
            <span className={a.success ? 'text-emerald-400' : 'text-red-400'}>{a.success ? 'успех' : 'отказ'}</span>
            <span className="text-text-dim">{a.ip}</span>
            {a.reason && <span className="text-red-300">{a.reason}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-surface/50 p-4">
      <div className="mb-3 text-[10px] font-semibold uppercase tracking-wider text-text-dim">{title}</div>
      <div className="space-y-3">{children}</div>
    </div>
  );
}
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <div className="w-48 shrink-0 text-sm text-text-muted">{label}</div>
      <div className="flex-1">{children}</div>
    </div>
  );
}
