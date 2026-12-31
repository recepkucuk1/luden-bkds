/**
 * HTTP API + WebSocket endpoint'leri
 *
 * Auth modeli:
 *   - Localhost (Mac webview, Tauri, dev'de Nuxt) → her zaman güvenilir, auth bypass
 *   - LAN (telefonlar) → Authorization: Bearer <token> şart
 *   - Yabancı web siteleri → localhost'tan gelseler de 403 (originGuard.ts)
 *   - Public endpoint'ler (auth gerekmez): /healthz, /api/setup/status, /api/auth/pair
 *   - Localhost-only endpoint'ler: /api/setup/test, /api/setup/save, /api/auth/pair-code, /api/auth/devices
 *
 * Setup wizard endpoint'leri:
 *   GET  /api/setup/status     → kurulu mu, hangi URL/username (şifre yok)
 *   POST /api/setup/test       → verilen credentials ile login dener (LOCALHOST-ONLY)
 *   POST /api/setup/save       → bilgileri kaydet, polling başlat (LOCALHOST-ONLY)
 *
 * Auth endpoint'leri:
 *   GET  /api/auth/pair-code   → aktif pair-code (LOCALHOST-ONLY, Mac UI'da gösterilir)
 *   POST /api/auth/pair        → pair-code doğrula, device token üret
 *   GET  /api/auth/devices     → kayıtlı token sayısı (LOCALHOST-ONLY)
 *   POST /api/auth/revoke-all  → tüm token'ları iptal (LOCALHOST-ONLY)
 *
 * Veli ekranı (girişteki televizyon) kendi izniyle çalışır: routes/screen.ts
 *
 * Lisans:
 *   POST /api/license/report   → penceredeki lisans kontrolünün sonucu (LOCALHOST-ONLY)
 *
 * Veri endpoint'leri (config + token gerekir; abonelik engelinde telefona 402):
 *   GET  /api/snapshot
 *   GET  /api/individuals/:uuid
 *   GET  /api/individuals/:uuid/activities   (?date=YYYY-MM-DD, yoksa bugün)
 *   GET  /api/photos/*
 *
 * WebSocket (token query param ile):
 *   GET  /ws?token=<device-token>
 *
 * Health:
 *   GET  /healthz  (public)
 */

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { registerOriginGuard } from './originGuard.js';
import { networkInterfaces, platform, release, arch, totalmem, freemem, uptime } from 'node:os';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { InnovaBryAdapter } from '../adapters/innova.js';
import type { CacheService } from '../services/cache.js';
import type { KeepCounting } from '../services/keepCounting.js';
import { isTodayInTurkey, type PresenceService } from '../services/presence.js';
import { calculateLessons } from '../services/lessons.js';
import type { PollingService, NewActivityEvent, BryStatus } from '../services/polling.js';
import type { ConfigService } from '../services/config.js';
import type { AuthService } from '../services/auth.js';
import { ScreenFeed } from '../services/screenFeed.js';
import type { ScreenAccess } from '../services/screenAccess.js';
import type { LicenseGate, LicenseReport } from '../services/licenseGate.js';
import type { InnovaIndividual } from '../types/innova.js';
import {
  registerScreenRoutes,
  SCREEN_LOCALHOST_ONLY_PATHS,
  SCREEN_OWN_AUTH_PATHS,
} from './screen.js';

// Telefon bu süreden uzun sessizliği kopmuş bağlantı sayar
// (frontend utils/connection.ts → WS_SILENCE_LIMIT_MS bunun 3 katı).
const WS_HEARTBEAT_MS = 15_000;

/**
 * Engel kodu özel nitelikli sağlık verisidir (LEGAL_AND_KVKK.md §4): toplu
 * listelerde ve canlı mesajlarda telefona hiç gönderilmez. Yalnız kişi
 * detayında ("Detayları göster") ve CSV raporlarında bulunur.
 */
function withoutDisabilityCode(ind: InnovaIndividual): Omit<InnovaIndividual, 'disability_code'> {
  const { disability_code: _hidden, ...rest } = ind;
  return rest;
}

export interface RouteDeps {
  adapter: InnovaBryAdapter;
  cache: CacheService;
  presence: PresenceService;
  keepCounting: KeepCounting;
  polling: PollingService;
  configService: ConfigService;
  authService: AuthService;
  screenAccess: ScreenAccess;
  screenPageVersion: string;
  licenseGate: LicenseGate;
  // Config kaydedilince çağrılır — server.ts'in polling'i başlatması için
  onConfigured: () => void;
  wsHeartbeatMs?: number;
}

/**
 * Localhost'tan mı geliyor? Mac webview, Tauri, dev'de Nuxt — hepsi 127.0.0.1 / ::1.
 */
function isLocalhost(req: FastifyRequest): boolean {
  const ip = req.socket.remoteAddress ?? '';
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

/**
 * Token'ı Authorization header'dan ya da query param'dan al.
 * Query param fallback: <img src> gibi auth header ekleyemeyen request'ler için.
 */
function extractToken(req: FastifyRequest): string | undefined {
  const auth = req.headers.authorization ?? '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (m) return m[1];
  const qToken = (req.query as any)?.token;
  if (typeof qToken === 'string' && qToken.length > 0) return qToken;
  return undefined;
}

/**
 * Public path'ler: hiç auth check yapılmaz.
 * Diğer path'ler için: localhost ise geçer, değilse Bearer token gerekir.
 */
const PUBLIC_PATHS = new Set<string>([
  '/healthz',
  '/api/setup/status',
  '/api/auth/pair',
  ...SCREEN_OWN_AUTH_PATHS,
]);

const LOCALHOST_ONLY_PATHS = new Set<string>([
  '/api/setup/test',
  '/api/setup/save',
  '/api/auth/pair-code',
  '/api/auth/rotate-pair-code',
  '/api/auth/devices',
  '/api/auth/revoke-all',
  '/api/network/info',
  '/api/diagnostics',
  '/api/diagnostics/log',
  ...SCREEN_LOCALHOST_ONLY_PATHS,
  '/api/license/report',
]);

/** Penceredeki lisans kontrolünün sonucu; anlaşılmıyorsa null. */
function parseLicenseReport(body: any): LicenseReport | null {
  switch (body?.result) {
    case 'valid':
      return { result: 'valid', paidUntil: typeof body.paidUntil === 'string' ? body.paidUntil : null };
    case 'refused':
      return { result: 'refused', revoked: body.revoked === true };
    case 'unreachable':
      return { result: 'unreachable' };
    default:
      return null;
  }
}

export async function registerRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const {
    adapter, cache, presence, keepCounting, polling, configService, authService, licenseGate, onConfigured,
  } = deps;
  const wsHeartbeatMs = deps.wsHeartbeatMs ?? WS_HEARTBEAT_MS;

  await registerOriginGuard(app);

  // ─── Auth middleware (preHandler) ─────────────────────────
  // Sadece /api/ ve /ws path'leri korumalı.
  // Static dosyalar (HTML/JS/CSS/images, /_nuxt/*, /pair sayfası vb.)
  // auth'suz erişilebilir olmalı — telefon önce uygulamayı yüklesin,
  // sonra middleware tarafında /pair'e yönlensin.
  //
  // Karar istekteki ham adrese göre değil, eşleşen rotaya (`routeOptions.url`) göre
  // verilir: denetim ile yönlendirici aynı adrese bakmalı.
  app.addHook('preHandler', async (req, reply) => {
    const url = req.routeOptions.url ?? '';

    // WebSocket upgrade — preHandler'da socket henüz upgrade olmadan yakalanır.
    // /ws için ayrı handle ediyoruz (aşağıda websocket route içinde).
    if (url === '/ws') return;

    // /api/ olmayan her path static asset → auth gerekmez
    // (frontend HTML/JS, /pair sayfası, /icon.svg, /_nuxt/..., /sw.js, manifest, vb.)
    if (!url.startsWith('/api/')) return;

    if (PUBLIC_PATHS.has(url)) return;

    const local = isLocalhost(req);
    if (LOCALHOST_ONLY_PATHS.has(url)) {
      if (!local) {
        reply.code(403).send({ error: 'Bu işlem yalnızca cihazın kendisinden yapılabilir' });
        return;
      }
      return;
    }

    // Standart korumalı endpoint: localhost geçer, değilse token şart
    if (local) return;
    const token = extractToken(req);
    if (!authService.isValidToken(token)) {
      reply.code(401).send({ error: 'Cihaz eşleştirmesi gerekli', needsPair: true });
      return;
    }
    // 401 değil: telefon 401'de eşleşmesini siler
    if (licenseGate.isBlocked()) {
      reply.code(402).send({ error: licenseGate.phoneMessage() });
      return;
    }
  });

  // Config gerektiren endpoint'ler için guard
  const requireConfig = (reply: any): boolean => {
    if (!configService.isConfigured()) {
      reply.code(503).send({
        error: 'BRY yapılandırılmamış',
        needsSetup: true,
      });
      return false;
    }
    return true;
  };

  // ─── Health ───────────────────────────────────────────────
  app.get('/healthz', async () => {
    const pollingStats = polling.getStats();
    return {
      ok: true,
      time: new Date().toISOString(),
      configured: configService.isConfigured(),
      polling: {
        running: pollingStats.isRunning,
        inBackoff: pollingStats.isInBackoff,
        consecutiveErrors: pollingStats.consecutiveErrors,
        currentDelayMs: pollingStats.currentDelayMs,
        lastSuccessAt: pollingStats.lastSuccessAt,
      },
    };
  });

  // ─── Setup wizard ─────────────────────────────────────────
  app.get('/api/setup/status', async () => ({
    configured: configService.isConfigured(),
    info: configService.publicInfo(),
  }));

  app.post<{
    Body: { baseUrl: string; username: string; password: string };
  }>('/api/setup/test', async (req, reply) => {
    const { baseUrl, username, password } = req.body || ({} as any);
    if (!baseUrl || !username || !password) {
      return reply.code(400).send({ ok: false, error: 'Tüm alanlar gerekli' });
    }
    const cleanUrl = baseUrl.replace(/\/+$/, '');
    return adapter.testCredentials({ baseUrl: cleanUrl, username, password });
  });

  app.post<{
    Body: { baseUrl: string; username: string; password: string };
  }>('/api/setup/save', async (req, reply) => {
    const { baseUrl, username, password } = req.body || ({} as any);
    if (!baseUrl || !username || !password) {
      return reply.code(400).send({ error: 'Tüm alanlar gerekli' });
    }
    const cleanUrl = baseUrl.replace(/\/+$/, '');

    // Önce test et — yanlış bilgi kaydetmeyelim
    const test = await adapter.testCredentials({ baseUrl: cleanUrl, username, password });
    if (!test.ok) {
      return reply
        .code(400)
        .send({ error: test.error || 'Kimlik doğrulanamadı', macBlocked: test.macBlocked });
    }

    await configService.save({ baseUrl: cleanUrl, username, password });
    onConfigured();

    return { ok: true, info: configService.publicInfo() };
  });

  // ─── Auth (pair-code) ─────────────────────────────────────
  app.get('/api/auth/pair-code', async () => ({
    code: authService.getCurrentPairCode(),
    expiresAt: new Date(authService.getPairCodeExpiry()).toISOString(),
  }));

  app.post<{ Body: { code: string } }>('/api/auth/pair', async (req, reply) => {
    const code = (req.body?.code ?? '').toString();
    if (!code) {
      return reply.code(400).send({ error: 'Kod gerekli' });
    }
    const token = authService.verifyCodeAndIssueToken(code);
    if (!token) {
      return reply.code(401).send({ error: 'Kod geçersiz veya süresi dolmuş' });
    }
    return { ok: true, token };
  });

  app.post('/api/auth/rotate-pair-code', async () => ({
    code: authService.forceRotateCode(),
    expiresAt: new Date(authService.getPairCodeExpiry()).toISOString(),
  }));

  // ─── Lisans (localhost-only) ───────────────────────────────
  app.post<{ Body: unknown }>('/api/license/report', async (req, reply) => {
    const report = parseLicenseReport(req.body);
    if (!report) return reply.code(400).send({ error: 'Lisans sonucu anlaşılamadı' });
    await licenseGate.report(report);
    return { phonesBlocked: licenseGate.isBlocked(), phonesCloseAt: licenseGate.phonesCloseAt() };
  });

  // ─── Diagnostics (localhost-only) ──────────────────────────
  // Mac/PC admin'in "neden çalışmıyor" diye sorgulayabileceği özet endpoint.
  // Sistem + polling + BRY + auth durumu tek görsel. PII içermez.
  app.get('/api/diagnostics', async () => {
    const stats = polling.getStats();
    const cfg = configService.publicInfo();
    return {
      app: {
        time: new Date().toISOString(),
        node: process.version,
        platform: platform(),
        platformRelease: release(),
        arch: arch(),
        backendUptimeSec: Math.floor(process.uptime()),
        osUptimeSec: Math.floor(uptime()),
        memUsedMB: Math.floor((totalmem() - freemem()) / 1024 / 1024),
        memTotalMB: Math.floor(totalmem() / 1024 / 1024),
      },
      bry: {
        configured: configService.isConfigured(),
        baseUrl: cfg?.baseUrl ?? null,
        username: cfg?.username ?? null,
        configuredAt: cfg?.configuredAt ?? null,
      },
      polling: stats,
      auth: {
        registeredDevices: authService.tokenCount(),
        pairCodeExpiresAt: new Date(authService.getPairCodeExpiry()).toISOString(),
      },
      secretStore: configService.describeSecretStore(),
    };
  });

  // Log dosyası (Tauri'nin yazdığı tauri.log) — son N satır.
  // Kullanıcı sorun bildirirken bunu paylaşabilsin diye.
  app.get<{ Querystring: { lines?: string } }>(
    '/api/diagnostics/log',
    async (req, reply) => {
      const dataDir = process.env.LUDEN_DATA_DIR;
      if (!dataDir) {
        return reply.code(404).send({ error: 'LUDEN_DATA_DIR set değil (dev mode?)' });
      }
      const logPath = join(dataDir, 'tauri.log');
      if (!existsSync(logPath)) {
        return { lines: [], path: logPath, size: 0, exists: false };
      }
      try {
        const requestedLines = Math.min(
          Math.max(parseInt(req.query.lines ?? '200', 10) || 200, 10),
          2000,
        );
        const stats = await stat(logPath);
        const content = await readFile(logPath, 'utf-8');
        const allLines = content.split('\n').filter(Boolean);
        const tail = allLines.slice(-requestedLines);
        return {
          path: logPath,
          size: stats.size,
          exists: true,
          totalLines: allLines.length,
          lines: tail,
        };
      } catch (err: any) {
        return reply.code(500).send({ error: err?.message ?? 'log okunamadı' });
      }
    },
  );

  // ─── Network info (localhost-only) ─────────────────────────
  // Telefondan bağlanmak için kullanıcıya gösterilecek Mac/PC LAN IP'si.
  // Birden çok arayüz olabilir (Wi-Fi en0, ethernet en1, vb.) — hepsi döner,
  // UI ilk geçerli olanı belirgin gösterir.
  app.get('/api/network/info', async () => {
    const port = Number(process.env.PORT ?? 8787);
    const ifaces = networkInterfaces();
    const urls: string[] = [];
    for (const name of Object.keys(ifaces)) {
      const list = ifaces[name];
      if (!list) continue;
      for (const net of list) {
        if (net.family === 'IPv4' && !net.internal) {
          urls.push(`http://${net.address}:${port}`);
        }
      }
    }
    return { port, urls };
  });

  app.get('/api/auth/devices', async () => ({
    count: authService.tokenCount(),
  }));

  app.post('/api/auth/revoke-all', async () => {
    await authService.revokeAll();
    return { ok: true };
  });

  // ─── Veli ekranı ──────────────────────────────────────────
  const { screenAccess } = deps;
  const isScreenActive = () => screenAccess.activeCount() > 0;
  polling.setScreenActive(isScreenActive);
  registerScreenRoutes(app, {
    access: screenAccess,
    feed: new ScreenFeed(presence, polling, isScreenActive),
    pageVersion: deps.screenPageVersion,
    isLocalhost,
    isBlocked: () => licenseGate.isBlocked(),
  });

  // ─── Anasayfa snapshot ────────────────────────────────────
  // `?date=YYYY-MM-DD` verilirse o günün snapshot'ı (geçmiş veri).
  // Verilmezse bugün. Geçmiş günler için cache 5 dk; bugün için no-store
  // (polling/WS canlı veri sağlar).
  app.get<{ Querystring: { date?: string } }>('/api/snapshot', async (req, reply) => {
    if (!requireConfig(reply)) return;
    const date = req.query?.date;
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return reply.code(400).send({ error: 'date YYYY-MM-DD formatında olmalı' });
    }
    try {
      const data = await presence.getSnapshot({ date });
      reply.header('Cache-Control', data.isToday ? 'no-store' : 'private, max-age=300');
      // Liste geldi demek BKDS ayakta; polling uzun beklemedeyse onu da uyandır.
      polling.retryNow();
      return {
        ...data,
        presence: data.presence.map((p) => ({
          ...p,
          individual: withoutDisabilityCode(p.individual),
        })),
      };
    } catch (err) {
      app.log.error({ err, date }, 'snapshot failed');
      return reply.code(502).send({ error: 'INNOVA bağlantısı kurulamadı' });
    }
  });

  // ─── Aylık rapor (MEB hazırlığı için CSV) ─────────────────
  // `?month=YYYY-MM` opsiyonel — verilmezse bu ay.
  // Her birey için ayda gelinen gün sayısı + birey meta. CSV indir butonu için.
  app.get<{ Querystring: { month?: string; format?: string } }>(
    '/api/monthly-report',
    async (req, reply) => {
      if (!requireConfig(reply)) return;
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
      const month = req.query?.month ?? today.slice(0, 7);
      const format = req.query?.format ?? 'csv';

      if (!/^\d{4}-\d{2}$/.test(month)) {
        return reply.code(400).send({ error: 'month YYYY-MM formatında olmalı' });
      }

      try {
        const rows = await presence.getMonthlyReport(month);

        if (format === 'json') {
          reply.header('Cache-Control', 'private, max-age=300');
          return { month, rows };
        }

        // CSV (default)
        const escape = (v: string | number | null | undefined): string => {
          if (v === null || v === undefined) return '';
          const s = String(v);
          if (s.includes(',') || s.includes('"') || s.includes('\n')) {
            return `"${s.replace(/"/g, '""')}"`;
          }
          return s;
        };

        const fmtTime = (iso: string | null): string => {
          if (!iso) return '';
          return new Date(iso).toLocaleTimeString('tr-TR', {
            hour: '2-digit',
            minute: '2-digit',
            timeZone: 'Europe/Istanbul',
          });
        };

        const header = [
          'Tarih', 'Birey', 'TC No', 'Tip', 'Engel Kodu',
          'İlk Giriş', 'Son Çıkış', 'Süre (dk)', 'Ders',
          'Manuel Eşleşme',
        ];
        const csvRows = rows.map((r) => [
          escape(r.date),
          escape(r.full_name),
          escape(r.identity_number),
          escape(r.individual_type === 1 ? 'Birey' : 'Personel'),
          escape(r.disability_code),
          escape(fmtTime(r.firstEntry)),
          escape(fmtTime(r.lastExit)),
          r.durationMinutes ?? '',
          r.lessons ?? '',
          escape(r.hasManualMatch ? 'Evet' : ''),
        ].join(','));

        // UTF-8 BOM — Excel Türkçe karakterleri doğru açar
        const csv = '﻿' + [header.join(','), ...csvRows].join('\n');

        // .type() + .send() — Fastify'ın string'i JSON-serialize etmesini engeller
        return reply
          .type('text/csv; charset=utf-8')
          .header('Content-Disposition', `attachment; filename="bry-takip-${month}.csv"`)
          .send(csv);
      } catch (err) {
        app.log.error({ err, month }, 'monthly-report failed');
        return reply.code(502).send({ error: 'Rapor üretilemedi' });
      }
    },
  );

  // ─── Günlük rapor (CSV) ───────────────────────────────────
  // O günün anlık snapshot'undan birey × giriş/çıkış/süre tablosu.
  app.get<{ Querystring: { date?: string; format?: string } }>(
    '/api/daily-report',
    async (req, reply) => {
      if (!requireConfig(reply)) return;
      const date = req.query?.date;
      if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return reply.code(400).send({ error: 'date YYYY-MM-DD formatında olmalı' });
      }

      try {
        const snapshot = await presence.getSnapshot({ date });
        const escape = (v: string | number | null | undefined): string => {
          if (v === null || v === undefined) return '';
          const s = String(v);
          if (s.includes(',') || s.includes('"') || s.includes('\n')) {
            return `"${s.replace(/"/g, '""')}"`;
          }
          return s;
        };
        const fmtTime = (iso: string | null): string => {
          if (!iso) return '';
          return new Date(iso).toLocaleTimeString('tr-TR', {
            hour: '2-digit',
            minute: '2-digit',
            timeZone: 'Europe/Istanbul',
          });
        };

        const header = [
          'Birey', 'TC No', 'Tip', 'Engel Kodu',
          'İlk Giriş', 'Son Çıkış', 'Süre (dk)', 'Ders',
          'Aktivite Sayısı', 'Manuel Eşleşme',
        ];

        // Süre ve ders sayısı hibrit:
        // - Çıkış yapmışsa: lastActivity (donuk, gerçek son okuma)
        // - İçerideyse (bugün, tek okuma): Date.now()
        // - Geçmiş günde tek okuma: süre 0 (aylık rapor ve takvim de böyle)
        const nowMs = Date.now();
        const rows = snapshot.presence.map((p) => {
          const firstMs = p.firstEntry ? new Date(p.firstEntry).getTime() : null;
          const endMs = p.lastExit || !snapshot.isToday
            ? new Date(p.lastActivity.activity_time).getTime()
            : nowMs;
          const duration = firstMs !== null
            ? Math.max(0, Math.floor((endMs - firstMs) / 60000))
            : '';
          let lessons: number | '' = '';
          if (p.individual.individual_type === 1 && p.firstEntry && firstMs !== null) {
            lessons = calculateLessons(p.firstEntry, null, endMs).lessons;
          }
          return [
            escape(p.individual.full_name),
            escape(p.individual.identity_number),
            escape(p.individual.individual_type === 1 ? 'Birey' : 'Personel'),
            escape(p.individual.disability_code),
            escape(fmtTime(p.firstEntry)),
            escape(fmtTime(p.lastExit)),
            duration,
            lessons,
            p.todayActivityCount,
            escape(p.hasManualMatch ? 'Evet' : ''),
          ].join(',');
        });

        const csv = '﻿' + [header.join(','), ...rows].join('\n');
        return reply
          .type('text/csv; charset=utf-8')
          .header('Content-Disposition', `attachment; filename="bry-takip-${snapshot.date}.csv"`)
          .send(csv);
      } catch (err) {
        app.log.error({ err, date }, 'daily-report failed');
        return reply.code(502).send({ error: 'Günlük rapor üretilemedi' });
      }
    },
  );

  // ─── Bireyler kataloğu (yokluk takibi) ────────────────────
  // Tüm kayıtlı bireyler + son 7 gün içinde görülen son aktivite zamanı.
  // INNOVA list endpoint'i bağımlı; yoksa 502 yükselir.
  app.get<{ Querystring: { days?: string } }>('/api/individuals-catalog', async (req, reply) => {
    if (!requireConfig(reply)) return;
    const days = Math.min(Math.max(parseInt(req.query?.days ?? '30', 10) || 30, 1), 60);
    try {
      const data = await presence.getAllIndividuals({ lookBackDays: days });
      reply.header('Cache-Control', 'private, max-age=300');
      return {
        ...data,
        individuals: data.individuals.map((e) => ({
          ...e,
          individual: withoutDisabilityCode(e.individual),
        })),
      };
    } catch (err) {
      app.log.error({ err }, 'individuals-catalog failed');
      return reply.code(502).send({ error: 'INNOVA bireyler listesi alınamadı' });
    }
  });

  // ─── Haftalık karşılaştırma ───────────────────────────────
  // Son 7 gün vs önceki 7 gün — kaç farklı birey + günlük sayım.
  // 14 summary çağrısı yapar; 1 dk Cache-Control ile sık çağrımı dampler.
  app.get('/api/weekly-comparison', async (_req, reply) => {
    if (!requireConfig(reply)) return;
    try {
      const data = await presence.getWeeklyComparison();
      reply.header('Cache-Control', 'private, max-age=60');
      return data;
    } catch (err) {
      app.log.error({ err }, 'weekly-comparison failed');
      return reply.code(502).send({ error: 'INNOVA bağlantısı kurulamadı' });
    }
  });

  // ─── Takvim: ay genel görünümü (A) ────────────────────────
  // `?month=YYYY-MM` opsiyonel — verilmezse bu ay. PII içermez.
  app.get<{ Querystring: { month?: string } }>('/api/calendar/month', async (req, reply) => {
    if (!requireConfig(reply)) return;
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
    const month = req.query?.month ?? today.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) {
      return reply.code(400).send({ error: 'month YYYY-MM formatında olmalı' });
    }
    try {
      const data = await presence.getCalendarMonth(month);
      const past = month < today.slice(0, 7);
      reply.header('Cache-Control', past ? 'private, max-age=86400' : 'private, max-age=60');
      return data;
    } catch (err) {
      app.log.error({ err, month }, 'calendar month failed');
      return reply.code(502).send({ error: 'INNOVA bağlantısı kurulamadı' });
    }
  });

  // ─── Takvim: kişi devam ayı (B) ───────────────────────────
  // `?month=YYYY-MM` opsiyonel. Yalnız bakılan kişinin maskeli adını taşır.
  app.get<{ Params: { uuid: string }; Querystring: { month?: string } }>(
    '/api/calendar/individual/:uuid',
    async (req, reply) => {
      if (!requireConfig(reply)) return;
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
      const month = req.query?.month ?? today.slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(month)) {
        return reply.code(400).send({ error: 'month YYYY-MM formatında olmalı' });
      }
      try {
        const data = await presence.getIndividualMonth(req.params.uuid, month);
        const past = month < today.slice(0, 7);
        reply.header('Cache-Control', past ? 'private, max-age=86400' : 'private, max-age=60');
        return data;
      } catch (err) {
        app.log.error({ err, uuid: req.params.uuid, month }, 'calendar individual failed');
        return reply.code(502).send({ error: 'INNOVA bağlantısı kurulamadı' });
      }
    },
  );

  // ─── Manuel eşleşmeler ────────────────────────────────────
  // `?date=YYYY-MM-DD` opsiyonel — verilmezse bugün.
  // is_matched_manually=true olan tüm aktivitelerin listesi + benzerlik skoru.
  app.get<{ Querystring: { date?: string } }>('/api/manual-matches', async (req, reply) => {
    if (!requireConfig(reply)) return;
    const date = req.query?.date;
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return reply.code(400).send({ error: 'date YYYY-MM-DD formatında olmalı' });
    }
    try {
      const data = await presence.getManualMatches({ date });
      reply.header('Cache-Control', data.isToday ? 'no-store' : 'private, max-age=300');
      return data;
    } catch (err) {
      app.log.error({ err, date }, 'manual-matches failed');
      return reply.code(502).send({ error: 'INNOVA bağlantısı kurulamadı' });
    }
  });

  // ─── Birey detay ──────────────────────────────────────────
  app.get<{ Params: { uuid: string } }>('/api/individuals/:uuid', async (req, reply) => {
    if (!requireConfig(reply)) return;
    try {
      const individual = await cache.getIndividual(req.params.uuid);
      return individual;
    } catch (err) {
      return reply.code(404).send({ error: 'Birey bulunamadı' });
    }
  });

  app.get<{ Params: { uuid: string }; Querystring: { date?: string } }>(
    '/api/individuals/:uuid/activities',
    async (req, reply) => {
      if (!requireConfig(reply)) return;
      const date = req.query?.date;
      if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return reply.code(400).send({ error: 'date YYYY-MM-DD formatında olmalı' });
      }
      const { uuid } = req.params;
      const isToday = !date || isTodayInTurkey(date);
      try {
        const activities = isToday
          ? await cache.getActivities(uuid)
          : await cache.getActivitiesForDate(uuid, date);
        const individual = await cache.getIndividual(uuid).catch(() => null);
        const isContinued =
          isToday && activities.length > 0 && activities.every((a) => keepCounting.isActive(uuid, a.activity_time));
        return { individual, activities, isContinued };
      } catch (err) {
        return reply.code(404).send({ error: 'Birey bulunamadı' });
      }
    },
  );

  // ─── "Saymaya devam et" ───────────────────────────────────
  // Çıkmış görünen öğrencinin sayımını elle sürdürür (bkz. keepCounting.ts).
  // Ekran, gördüğü son okumanın kimliğini gönderir: o sırada gerçek çıkış okunmuşsa
  // sayım sürmez. `snapshotReady` bütün cihazların listesini tazeler.
  app.post<{ Params: { uuid: string }; Body: { activityUuid?: string } | null }>(
    '/api/individuals/:uuid/keep-counting',
    async (req, reply) => {
      if (!requireConfig(reply)) return;
      const { uuid } = req.params;
      const activities = await cache.getActivities(uuid).catch(() => []);
      const seen = activities.find((a) => a.uuid === req.body?.activityUuid);
      if (!seen) return reply.code(404).send({ error: 'Okuma bulunamadı' });
      await keepCounting.start(uuid, seen.activity_time);
      polling.emit('snapshotReady');
      return { ok: true };
    },
  );

  app.post<{ Params: { uuid: string } }>(
    '/api/individuals/:uuid/keep-counting/stop',
    async (req, reply) => {
      if (!requireConfig(reply)) return;
      await keepCounting.stop(req.params.uuid);
      polling.emit('snapshotReady');
      return { ok: true };
    },
  );

  // ─── ROI Foto Proxy ───────────────────────────────────────
  app.get<{ Params: { '*': string } }>('/api/photos/*', async (req, reply) => {
    if (!requireConfig(reply)) return;
    const path = req.params['*'];
    if (!/^[a-z0-9-]+_roi\/\d{4}\/\d{1,2}\/\d{1,2}\/[a-f0-9-]+\.jpg$/i.test(path)) {
      return reply.code(400).send({ error: 'Geçersiz fotoğraf yolu' });
    }
    // Foto portu BRY'nin baseUrl'inden türetilir (port 8000)
    const innovaBaseUrl = adapter.getBaseUrl();
    const photoBase = innovaBaseUrl.replace(/:\d+$/, ':8000');
    const upstream = `${photoBase}/media/${path}`;

    try {
      const upstreamRes = await fetch(upstream);
      if (!upstreamRes.ok || !upstreamRes.body) {
        return reply.code(upstreamRes.status).send();
      }
      reply.header('Content-Type', upstreamRes.headers.get('content-type') ?? 'image/jpeg');
      reply.header('Cache-Control', 'private, max-age=3600');
      return reply.send(Buffer.from(await upstreamRes.arrayBuffer()));
    } catch (err) {
      app.log.error({ err, upstream }, 'photo proxy failed');
      return reply.code(502).send();
    }
  });

  // ─── WebSocket ────────────────────────────────────────────
  // WS auth: localhost geçer, LAN'dan geliyorsa ?token=<device-token> şart.
  app.get<{ Querystring: { token?: string } }>(
    '/ws',
    { websocket: true },
    (socket, req) => {
      const local = isLocalhost(req);
      if (!local) {
        const token = req.query?.token;
        if (!authService.isValidToken(token)) {
          socket.close(1008, 'unauthorized');
          return;
        }
      }

      app.log.info('ws client connected');

      // Abonelik engelinde bağlantı açık kalır (açılınca telefon kendisi öğrensin)
      // ama giriş-çıkış gitmez.
      const licenseMessage = () => (local ? null : licenseGate.phoneMessage());

      const onNew = (e: NewActivityEvent) => {
        if (licenseMessage()) return;
        const individual = e.individual && withoutDisabilityCode(e.individual);
        socket.send(JSON.stringify({ type: 'newActivity', payload: { ...e, individual } }));
      };
      const onSnapshot = () => {
        if (licenseMessage()) return;
        socket.send(JSON.stringify({ type: 'snapshotReady' }));
      };

      const sendStatus = (status: BryStatus = polling.getBryStatus()) => {
        socket.send(JSON.stringify({ type: 'status', payload: status, licenseMessage: licenseMessage() }));
      };

      polling.on('newActivity', onNew);
      polling.on('snapshotReady', onSnapshot);
      polling.on('statusChange', sendStatus);
      // Düzenli yoklama: bilgisayar aniden kapanırsa/uyursa telefon bunu kapanma
      // mesajı almadan, sessizlikten anlar.
      const heartbeat = setInterval(() => sendStatus(), wsHeartbeatMs);

      socket.on('close', () => {
        polling.off('newActivity', onNew);
        polling.off('snapshotReady', onSnapshot);
        polling.off('statusChange', sendStatus);
        clearInterval(heartbeat);
        app.log.info('ws client disconnected');
      });

      socket.send(JSON.stringify({ type: 'hello', time: new Date().toISOString() }));
      sendStatus();
    },
  );
}
