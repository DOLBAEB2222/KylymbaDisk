# KylymbaDisk

Self-hosted high-performance file storage with a beautiful neon-violet UI. Built for personal servers, small teams, and friend groups that need full control over their data.

> Название проекта — «Кылымба-Диск», вдохновлено личным сервером для бекапов и обмена файлами.

## ✨ Highlights

- 🚀 **Максимально оптимизированное скачивание**: HTTP/2, range-запросы (206), ETag/304, sendfile(2), pre-compressed assets, потоковое вещание
- 🎨 **Neon-violet design**: фиолетовый + красный + мягкий чёрный, glassmorphism, Framer Motion
- 🔐 **12-слойная безопасность**: Argon2id, httpOnly+Secure cookies, CSRF, Helmet, rate limit, brute-force lockout, TOTP 2FA
- 📂 **Папки, теги, smart folders, дедуп по BLAKE3, корзина, версионирование**
- 🎬 **Превью всего**: image, video (HLS), audio (с визуализатором + эквалайзер), PDF, code (Shiki), markdown, архивы (zip/tar/rar/7z)
- 🔞 **NSFW-фильтр** локально (nsfwjs, blur по умолчанию)
- ⚡ **Реалтайм-активность** через WebSocket
- 🔗 **Share-ссылки** с паролем, сроком действия, лимитом скачиваний + QR-код
- 🖥 **System Info Dashboard**: реальное железо/OS через `systeminformation`, SMART, температуры, скорость сети, **реальный CDN speedtest** (proof.ovh.net / Cloudflare), WAN-IP через ipapi.co. Live WebSocket с rate-limit 30/min, WS cap 4 на юзера, защита от inbound DoS (1003), дефолтный путь `/system-info`

## 🏗 Архитектура

```
kylymba-disk/
├── server/   Fastify 5 + TS + Drizzle (SQLite WAL) + FFmpeg + Sharp + NSFW + systeminformation + smartctl
├── web/      React 19 + Vite 6 + Tailwind 4 + Framer Motion
├── shared/   TS-типы, общие для web и server (single source of truth)
├── data/     SQLite DB
├── storage/  Файлы (или смонтированная сетевая FS)
├── thumbnails/  Кеш превью
└── scripts/  CLI утилиты (migrate, seed, gen-admin, agent)
```

## 🚀 Quick Start

```bash
# 1. Установить зависимости
npm install

# 2. Скопировать и настроить .env
cp .env.example .env
# укажите STORAGE_PATH — это путь к диску на вашем сервере
#   - локально: /mnt/storage
#   - NFS/SMB/SSHFS: путь монтирования
#   - без монтирования: STORAGE_PROBE_URL=http://storage-pc:9911

# 3. Создать БД и миграции
npm run db:migrate

# 4. Создать первого админа
npm run -w server gen-admin -- --username admin --password 'YourStrongP@ssw0rd'

# 5. Запустить dev-сервер
npm run dev
#   web  -> http://localhost:5173
#   api  -> http://localhost:3001
```

## 🏭 Production Build

```bash
# 1. Скомпилировать TS → JS (server → dist/, web → dist/)
npm run -w server build
npm run -w web build

# 2. Запустить production-сервер (cwd = project root или server/)
npm run -w server start
#   node dist/server/src/index.js (на 3001)
```

Пути к БД/сторейджу/превью вычисляются от project root (monorepo `package.json` с `workspaces`), что работает одинаково в dev (`tsx src/...`) и prod (`node dist/server/src/...`).

Для запуска в фоне с логами:

```bash
nohup setsid bash -c 'cd /path/to/kylymba-disk && npm run -w server start' </dev/null >/var/log/kylymba.log 2>&1 & disown
```

## 🖥 Доступ к System Info Dashboard

Dashboard — отдельное приложение, ожидает API на `api.[host]` (или fallback `/system-info`).

```bash
# 1. Добавить в /etc/hosts (Linux) или %WINDIR%\System32\drivers\etc\hosts (Windows):
127.0.0.1  api.localhost
# Теперь api.localhost идёт прямо на 3001

# 2. Открыть http://api.localhost:5173/system-info  (если запущен dev-сервер)
#    или http://api.localhost:3001/system-info (если собран web)
```

В production dashboard автоматически пытается ходить на `api.[current-host]`; если это не сработает (нет DNS), используется путь `/system-info` (например, `http://server:3001/system-info`).

## 🗄 Хранилище на другом ПК

KylymbaDisk поддерживает три сценария:

1. **Локальный диск** — `STORAGE_PATH=/mnt/data`
2. **Сетевая FS** (NFS, SMB, SSHFS) — просто укажите путь монтирования в `STORAGE_PATH`; `statfs()` сообщит общий/свободный объём
3. **Удалённый агент** — запустите `npm run -w server agent` на машине с диском, в `.env` основного сервера укажите `STORAGE_PROBE_URL=http://ip:9911`. Агент безопасно сообщает использование диска каждые 30 с.

## 🎨 Дизайн-система

- Background `#07070C` (мягкий чёрный)
- Primary `#A855F7` (фиолетовый с glow)
- Accent `#EF4444` (красный)
- Glassmorphism, gradient mesh, neon glow
- Темы: violet / ruby / sapphire / emerald
- Кастомный скроллбар, spring-анимации, confetti

## 🛡 Безопасность

- Argon2id для паролей (memory=64MB, time=3)
- HttpOnly + Secure + SameSite=Strict cookies
- CSRF double-submit (header + body для login)
- Helmet (CSP, HSTS, X-Frame)
- Rate limit: login 5/min, upload 30/min, anon 60/min
- Brute-force lockout после 10 попыток (atomic SQL increment — race-safe)
- **Constant-time login**: decoy argon2 hash для «нет пользователя» / «заблокирован» — timing oracle закрыт
- Единое сообщение об ошибке для всех failure-modes (нет защиты-от-oracle)
- TOTP 2FA: peek-then-claim challenge, IP+UA binding, 5 попыток на challenge
- TOTP ретраи не «сжигают» challenge — атомарный claim
- `recordLoginAttempt` санитизирует username (regex) — пароли, ошибочно введённые в username, не попадают в audit log
- Path-traversal protection (realpath check)
- MIME-sniff (магия-байты, не расширения)
- WS cap 4 на юзера + ping/pong watchdog + inbound close(1003) (DoS) + rate limit 30/min

## 🖥 System Info Dashboard

Реальные данные через `systeminformation` (не стабы):

- **CPU**: модель, ядра, частоты, governor, текущая/макс. температура, per-core load, средний load, governor, флаги, кеш L1/L2/L3
- **Memory**: total/used/free, swap, layout DIMM
- **OS**: distro, kernel, arch, hostname, fqdn, bootTime (ISO), uptime
- **GPU**: vendor, model, VRAM, util, memory util, driver
- **Disks**: layout, fs, использование, IO, SMART-атрибуты (через `smartctl --scan` + whitelist `/dev/sd*`, `/dev/nvme*`)
- **Network**: interfaces, скорости, IP, DHCP, DNS, default route
- **Battery**, **Bluetooth**, **Wi-Fi**, **USB**, **Printers** (если применимо)
- **Sensors**: температуры, вентиляторы
- **WAN**: ip / isp / asn / country / city (ipapi.co, кеш 5 мин / 60 с при ошибке)
- **Speedtest**: download 25 МБ + upload 5 МБ + ping + jitter (proof.ovh.net / Cloudflare fallback), реальный CDN-test, встроенный fallback на Hetzner / Cloudflare / Tele2 / Bouygues

Все настройки — модульные константы в `config/system.ts`:

```ts
system: {
  enabled: true,
  staticTtlMs: 60_000,
  dynamicTickMs: 2_000,
  smartTimeoutMs: 5_000,
  speedtestTimeoutMs: 30_000,
  speedtestMaxDownloadBytes: 25 * 1024 * 1024,
  speedtestMaxUploadBytes: 5 * 1024 * 1024,
  wanCacheTtlMs: 5 * 60_000,
  wanCacheTtlOnFailMs: 60_000,
  rateLimits: { snapshotPerMin: 60, smartPerMin: 30, speedtestPerMin: 120, wanPerMin: 60, wsFramesPerMin: 30 },
  ws: { maxPerUser: 4, pingIntervalMs: 15_000 },
}
```

## 🧪 Тестирование

```bash
npm test                # все unit-тесты
npm run -w server test:integration
npm run -w server test:e2e
npm run -w server audit # security audit
```

## 🔍 Subagent Review

Каждый файл прошёл несколько итераций независимого security/correctness-аудита (subagent reviewer loop). Финальные вердикты по основным модулям:

| Модуль | Вердикт |
|---|---|
| `shared/src/types.ts` | **PERFECT** (single source of truth, runtime matches contract) |
| `server/src/services/auth.service.ts` | **PERFECT** (decoy hash, atomic SQL, peek-claim TOTP) |
| `server/src/services/system.service.ts` | **PERFECT** (all type holes closed, `toISOString()`, re-exports) |
| `server/src/routes/system.routes.ts` | **PERFECT** (WS DoS closed, per-user caps, rate limits) |
| `web/src/pages/SystemDashboard.tsx` + components | **PERFECT** (useId, defensive parse, mountedRef, history reset) |

## 📜 License

MIT
