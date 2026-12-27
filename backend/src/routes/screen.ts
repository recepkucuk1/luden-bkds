/**
 * Veli ekranı uçları (girişteki televizyon).
 *
 *   GET  /api/screen           → ekranın listesi (ekran izni ya da bilgisayarın kendisi)
 *   POST /api/screen/pair      → kodu doğrula, ekran izni ver
 *   GET  /api/screen/settings  → açık mı, kod, açık ekran sayısı (LOCALHOST-ONLY)
 *   POST /api/screen/enable    → aç (LOCALHOST-ONLY)
 *   POST /api/screen/disable   → kapat, bütün ekran izinlerini sil (LOCALHOST-ONLY)
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { trClock, type ScreenFeed } from '../services/screenFeed.js';
import type { ScreenAccess } from '../services/screenAccess.js';

/** Telefon izni istenmez; bu uçlar izne kendileri bakar. */
export const SCREEN_OWN_AUTH_PATHS = ['/api/screen', '/api/screen/pair'];
export const SCREEN_LOCALHOST_ONLY_PATHS = [
  '/api/screen/settings',
  '/api/screen/enable',
  '/api/screen/disable',
];

export interface ScreenRouteDeps {
  access: ScreenAccess;
  feed: ScreenFeed;
  /** Televizyondaki sayfanın sürümü; değişince sayfa kendini yeniler. */
  pageVersion: string;
  isLocalhost: (req: FastifyRequest) => boolean;
  /** Abonelik engeli var mı? Telefonlarla aynı karar (services/licenseGate.ts). */
  isBlocked: () => boolean;
}

export function registerScreenRoutes(app: FastifyInstance, deps: ScreenRouteDeps): void {
  const { access, feed, pageVersion, isLocalhost, isBlocked } = deps;
  const disabled = { error: 'Veli ekranı kapalı', disabled: true };

  app.get('/api/screen', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!access.isEnabled()) return reply.code(403).send(disabled);

    const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    const local = isLocalhost(req);
    if (!local && !access.isValidToken(token)) {
      return reply.code(401).send({ error: 'Ekran eşleştirmesi gerekli', needsPair: true });
    }
    access.seen(local ? 'bilgisayar' : token!);
    const now = Date.now();
    // Engelde sebep yazılmaz: ekranı veliler okur, sayfa "Şu an bilgi alınamıyor" der.
    // Bilgisayara kabloyla bağlı ekran da kapanır.
    const list = isBlocked() ? { ok: false, rows: [] } : await feed.read(now);
    return { version: pageVersion, clock: trClock(now), ...list };
  });

  app.post<{ Body: { code?: unknown } | null }>('/api/screen/pair', async (req, reply) => {
    if (!access.isEnabled()) return reply.code(403).send(disabled);
    const token = await access.pair(String(req.body?.code ?? ''));
    if (!token) return reply.code(401).send({ error: 'Kod yanlış ya da süresi dolmuş' });
    return { token };
  });

  // Kapalıyken kod üretilmez: girilecek bir ekran yok
  const settings = () => {
    const enabled = access.isEnabled();
    return {
      enabled,
      code: enabled ? access.code.current() : null,
      expiresAt: enabled ? new Date(access.code.expiresAt()).toISOString() : null,
      activeScreens: access.activeCount(),
    };
  };
  app.get('/api/screen/settings', async () => settings());
  app.post('/api/screen/enable', async () => {
    await access.enable();
    return settings();
  });
  app.post('/api/screen/disable', async () => {
    await access.disable();
    return settings();
  });
}
