import { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Lock, User, KeyRound, Sparkles, Shield } from 'lucide-react';
import { auth, health, type ApiError } from '../api/client';
import { useAuth } from '../stores/auth.store';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { toast } from '../stores/toast.store';
import { getCookie, getCsrfToken } from '../lib/utils';

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const setUser = useAuth((s) => s.setUser);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [challenge, setChallenge] = useState<{ id: string; expiresAt: string } | null>(null);
  const [siteName, setSiteName] = useState('Кылымба');
  const totpRef = useRef<HTMLInputElement>(null);

  const from = (location.state as { from?: string } | null)?.from ?? '/';

  useEffect(() => {
    health.check()
      .then((h) => setSiteName(h.siteName || 'Кылымба'))
      .catch(() => {});
  }, []);

  // Focus the 2FA input automatically when the challenge appears.
  useEffect(() => {
    if (challenge) totpRef.current?.focus();
  }, [challenge]);

  // Live countdown until the TOTP challenge expires (5 min).
  const [secondsLeft, setSecondsLeft] = useState(0);
  useEffect(() => {
    if (!challenge) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => {
      const ms = new Date(challenge.expiresAt).getTime() - Date.now();
      setSecondsLeft(Math.max(0, Math.floor(ms / 1000)));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [challenge]);

  const submitStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (challenge) return; // guarded by the form button below
    setLoading(true);
    try {
      const { user } = await auth.login(username, password);
      setUser(user);
      toast.success(`Добро пожаловать, ${user.displayName}!`);
      navigate(from, { replace: true });
    } catch (err) {
      const e = err as ApiError;
      if (e.code === 'TOTP_REQUIRED') {
        const body = (e.data ?? e.details ?? {}) as { challengeId?: string; expiresAt?: string };
        if (body.challengeId && body.expiresAt) {
          setChallenge({ id: body.challengeId, expiresAt: body.expiresAt });
          setTotpCode('');
          toast.info('Введите код 2FA');
        } else {
          toast.error('Сервер не выдал TOTP-челлендж');
        }
      } else if (e.status === 401) {
        toast.error('Неверный логин или пароль');
      } else if (e.status === 429) {
        toast.error('Слишком много попыток, попробуйте позже');
      } else {
        toast.error('Ошибка входа', e.message);
      }
    } finally {
      setLoading(false);
    }
  };

  const submitStep2 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge) return;
    if (totpCode.length !== 6) {
      toast.error('Введите 6 цифр');
      return;
    }
    setLoading(true);
    try {
      const { user } = await auth.loginTotp(challenge.id, totpCode);
      setUser(user);
      toast.success(`Добро пожаловать, ${user.displayName}!`);
      navigate(from, { replace: true });
    } catch (err) {
      const e = err as ApiError;
      if (e.status === 401) {
        toast.error('Неверный код 2FA');
        setTotpCode('');
        totpRef.current?.focus();
      } else if (e.status === 429) {
        toast.error('Слишком много попыток, войдите заново');
        setChallenge(null);
      } else {
        toast.error('Ошибка 2FA', e.message);
      }
    } finally {
      setLoading(false);
    }
  };

  const cancelTotp = () => {
    setChallenge(null);
    setTotpCode('');
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden p-4">
      <BgOrbs />
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.5, ease: 'easeOut' }}
        className="glass-strong relative z-10 w-full max-w-md rounded-3xl border border-border p-8 shadow-glass"
      >
        <div className="mb-8 text-center">
          <motion.div
            initial={{ rotate: -10, scale: 0 }}
            animate={{ rotate: 0, scale: 1 }}
            transition={{ delay: 0.2, type: 'spring', stiffness: 200 }}
            className="mx-auto mb-4 flex size-16 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-accent shadow-glow"
          >
            <Sparkles className="size-8 text-white" />
          </motion.div>
          <h1 className="gradient-text text-3xl font-bold tracking-tight">{siteName}</h1>
          <p className="mt-1 text-sm text-text-muted">Личное хранилище без компромиссов</p>
        </div>

        <AnimatePresence mode="wait">
          {!challenge ? (
            <motion.form
              key="step1"
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              onSubmit={submitStep1}
              className="space-y-4"
            >
              <Input
                label="Имя пользователя"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                leftIcon={<User className="size-4" />}
                autoComplete="username"
                autoFocus
                required
              />
              <Input
                label="Пароль"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                leftIcon={<Lock className="size-4" />}
                autoComplete="current-password"
                required
              />
              <Button type="submit" variant="primary" size="lg" loading={loading} glow className="w-full">
                Войти
                <KeyRound className="size-4" />
              </Button>
            </motion.form>
          ) : (
            <motion.form
              key="step2"
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 10 }}
              onSubmit={submitStep2}
              className="space-y-4"
            >
              <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs text-text-muted">
                <div className="font-medium text-text">Пароль принят</div>
                <div className="mt-0.5">
                  Войдите как <span className="font-mono text-text">{username}</span>. Введите 6-значный код из приложения-аутентификатора.
                </div>
              </div>
              <Input
                ref={totpRef}
                label="Код 2FA"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                leftIcon={<Shield className="size-4" />}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                maxLength={6}
                hint={secondsLeft > 0 ? `Код действителен ещё ${secondsLeft} сек` : 'Код истёк — нажмите «Отмена» и войдите заново'}
                required
              />
              <Button type="submit" variant="primary" size="lg" loading={loading} disabled={totpCode.length !== 6 || secondsLeft === 0} glow className="w-full">
                Подтвердить
                <KeyRound className="size-4" />
              </Button>
              <button
                type="button"
                onClick={cancelTotp}
                className="block w-full text-center text-xs text-text-dim hover:text-text"
              >
                Отмена — вернуться к логину
              </button>
            </motion.form>
          )}
        </AnimatePresence>

        <div className="mt-6 text-center text-xs text-text-dim">
          Защищено CSRF + cookies · argon2id + TOTP
        </div>
      </motion.div>
    </div>
  );
}

function BgOrbs() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <motion.div
        className="absolute -left-32 -top-32 size-96 rounded-full bg-primary/20 blur-3xl"
        animate={{ x: [0, 50, 0], y: [0, 30, 0] }}
        transition={{ duration: 12, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.div
        className="absolute -bottom-32 -right-32 size-96 rounded-full bg-accent/15 blur-3xl"
        animate={{ x: [0, -50, 0], y: [0, -30, 0] }}
        transition={{ duration: 14, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.div
        className="absolute left-1/2 top-1/2 size-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet-500/10 blur-3xl"
        animate={{ scale: [1, 1.2, 1] }}
        transition={{ duration: 8, repeat: Infinity, ease: 'easeInOut' }}
      />
    </div>
  );
}
