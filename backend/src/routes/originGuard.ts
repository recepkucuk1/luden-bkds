/**
 * Yabancı site denetimi
 *
 * Kurum bilgisayarındaki tarayıcı da 127.0.0.1'den bağlanır ve 127.0.0.1 token
 * istemeden geçer (routes/index.ts). Bu denetim olmasa o tarayıcıda açılan herhangi
 * bir site giriş-çıkış verisini okuyabilir, telefonların eşleşmesini silebilirdi.
 *
 * CORS başlığını kısmak yetmez: gövdesiz POST ön istek olmadan gelir ve işlem yapılır.
 * Bu yüzden istek burada, hiçbir uca ulaşmadan reddedilir. Adrese bakılmaz; yeni
 * eklenen uçlar, /ws ve kodlanmış adresler (/%61pi/...) kendiliğinden kapsanır.
 */

import type { FastifyInstance } from 'fastify';
import { isIP } from 'node:net';
import cors from '@fastify/cors';

/** Uygulamanın kendi penceresi. Liste yanlışsa masaüstü uygulaması tamamen susar. */
const APP_WINDOW_ORIGINS = new Set([
  'tauri://localhost', // macOS
  'http://tauri.localhost', // Windows
  'https://tauri.localhost', // Windows, useHttpsScheme açılırsa
]);

/** Bilgisayardaki tarayıcı ve geliştirme sunucusu (3000/3001). */
const LOOPBACK_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

/**
 * DNS rebinding: saldırgan kendi alan adını 127.0.0.1'e yönlendirirse tarayıcı isteği
 * "aynı kaynak" sayar, Origin denetimi işe yaramaz. Ama Host başlığında o alan adı
 * yazar. İnternetten alınamayan adlar kabul edilir: IP adresi, noktasız bilgisayar adı
 * (localhost, DESKTOP-AB12) ve .local (kurum-mac.local).
 */
function isLocalHost(host: string): boolean {
  const name = host.replace(/:\d+$/, '');
  return isIP(name.replace(/^\[(.*)\]$/, '$1')) !== 0 || /^[\w-]+(\.local)?$/i.test(name);
}

function isAllowedOrigin(origin: string, host: string | undefined): boolean {
  return (
    APP_WINDOW_ORIGINS.has(origin) ||
    LOOPBACK_ORIGIN.test(origin) ||
    origin === `http://${host}` // telefon: sayfa da bu backend'den yüklendi
  );
}

export async function registerOriginGuard(app: FastifyInstance): Promise<void> {
  // CORS'tan önce eklenmeli: yabancı kaynağa ön istek cevabı ve izin başlığı gitmesin.
  app.addHook('onRequest', async (req, reply) => {
    const { origin, host } = req.headers;
    // Tarayıcı Host'u her zaman gönderir; Origin'i ise <img> ve aynı kaynağa giden
    // GET isteklerinde göndermez. Olmayan başlık denetlenmez.
    if (host !== undefined && !isLocalHost(host)) {
      req.log.warn({ host, origin }, 'yabancı adresle gelen istek reddedildi');
      return reply.code(403).send({
        error: 'Bu adresle bağlanılamaz. Uygulamanın Ayarlar sayfasındaki adresi kullanın.',
      });
    }
    if (origin !== undefined && !isAllowedOrigin(origin, host)) {
      req.log.warn({ host, origin }, 'yabancı siteden gelen istek reddedildi');
      return reply.code(403).send({ error: 'Bu siteden bağlanılamaz' });
    }
  });

  // Buraya yalnız izinli kaynaklar ulaşır.
  await app.register(cors, { origin: true, credentials: true });
}
