/**
 * BRY Takip — Backend entry point
 *
 * Akış:
 *  1. ConfigService yükler (.data/config.json veya .env fallback)
 *  2. Config varsa adapter ayağa kalkar, polling başlar
 *  3. Config yoksa sadece HTTP sunucu açılır, /api/setup endpoint'leri çalışır
 *  4. Setup wizard'dan başarılı kayıt sonrası polling otomatik başlar
 */

import 'dotenv/config';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import Fastify from 'fastify';
import websocket from '@fastify/websocket';

import { InnovaBryAdapter } from './adapters/innova.js';
import { CacheService } from './services/cache.js';
import { KeepCounting } from './services/keepCounting.js';
import { PresenceService } from './services/presence.js';
import { PollingService } from './services/polling.js';
import { ConfigService } from './services/config.js';
import { AuthService } from './services/auth.js';
import { ScreenAccess } from './services/screenAccess.js';
import { LicenseGate } from './services/licenseGate.js';
import { registerRoutes } from './routes/index.js';

// ─── Config ─────────────────────────────────────────────────
const BASE_PORT = Number(process.env.PORT ?? 8787);
const MAX_PORT_TRIES = 10; // 8787..8796 arasını dene
// Veri klasörü:
// - Tauri içinde: LUDEN_DATA_DIR env ile gelir (Rust'ın app_data_dir'i)
//   örn: ~/Library/Application Support/com.brytakip.bkds/
// - Dev'de: cwd/.data (geliştirme rahatlığı için)
// .app'in içine yazamayız (Gatekeeper engelliyor), kullanıcı klasörüne yazmak zorundayız
const DATA_DIR = process.env.LUDEN_DATA_DIR || join(process.cwd(), '.data');

// ─── Bootstrap ──────────────────────────────────────────────
// pino-pretty transport bundle edilemediği için sadece dev modda kullanıyoruz.
// LUDEN_FRONTEND_DIST varsa Tauri içindeyiz, JSON log yeterli.
const isBundled = !!process.env.LUDEN_FRONTEND_DIST;

// Tauri içindeysek parent process'i (Tauri Rust kabuk) izle.
// Eğer parent öldüyse (Force Quit dahil), backend de kapansın ki port serbest kalsın.
//
// macOS/Linux'ta parent process ölünce child'ın ppid'i 1 (init/launchd) olur — orphan!
// Bu yüzden başlangıç ppid'ini saklayıp DEĞİŞMESİNİ izliyoruz.
// Sadece "parent yaşıyor mu" değil "parent hâlâ ESKİ parent mı" sorusu.
if (isBundled) {
  const originalParentPid = process.ppid;
  console.log(`[backend] Parent watch başladı, parent pid=${originalParentPid}`);

  setInterval(() => {
    const currentPpid = process.ppid;

    // Parent değişti mi? (Eski parent öldü, init bizi adopted etti)
    if (currentPpid !== originalParentPid) {
      console.log(
        `[backend] Parent değişti: ${originalParentPid} → ${currentPpid}. Eski parent öldü, kapanıyorum.`,
      );
      process.exit(0);
    }

    // Yedek kontrol: original parent hâlâ var mı?
    try {
      process.kill(originalParentPid, 0);
    } catch {
      console.log(`[backend] Parent (pid=${originalParentPid}) yok, kapanıyorum.`);
      process.exit(0);
    }
  }, 1000); // 1 saniyede bir kontrol — daha hızlı reaksiyon
}

const app = Fastify({
  logger: isBundled
    ? { level: 'info' }
    : {
        transport: {
          target: 'pino-pretty',
          options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' },
        },
      },
});

await app.register(websocket);

// Tauri ortamında: frontend statik dosyalarını backend'in kendisinden servis et.
// Bu sayede tek port'ta hem API hem UI olur.
// Dev'de bu env değişkeni boş — Nuxt dev server kullanılır (port 3000).
const frontendDistPath = process.env.LUDEN_FRONTEND_DIST;
let screenPageVersion = 'dev';
if (frontendDistPath) {
  const fs = await import('node:fs');
  const path = await import('node:path');

  // Debug — neyin nerede olduğunu logla
  console.log(`→ LUDEN_FRONTEND_DIST: ${frontendDistPath}`);
  console.log(`→ Klasör var mı: ${fs.existsSync(frontendDistPath)}`);
  if (fs.existsSync(frontendDistPath)) {
    const items = fs.readdirSync(frontendDistPath);
    console.log(`→ İçerik: ${items.join(', ')}`);
    const nuxtDir = path.join(frontendDistPath, '_nuxt');
    if (fs.existsSync(nuxtDir)) {
      const nuxtFiles = fs.readdirSync(nuxtDir).slice(0, 5);
      console.log(`→ _nuxt örnek dosyalar: ${nuxtFiles.join(', ')}`);
    } else {
      console.log(`✗ _nuxt klasörü YOK: ${nuxtDir}`);
    }
  }

  const staticPlugin = await import('@fastify/static');
  await app.register(staticPlugin.default, {
    root: frontendDistPath,
    prefix: '/',
    decorateReply: true,
  });

  // Veli ekranı: televizyona yazılacak kısa adres. Sayfa uygulamadan bağımsız tek dosyadır.
  const screenPage = join(frontendDistPath, 'ekran.html');
  if (existsSync(screenPage)) {
    screenPageVersion = createHash('sha256').update(readFileSync(screenPage)).digest('hex').slice(0, 12);
    app.get('/ekran', async (_req, reply) =>
      reply.header('Cache-Control', 'no-store').sendFile('ekran.html', { cacheControl: false }),
    );
  }

  // SPA fallback — sadece "sayfa yolları" için (uzantısız, /api olmayan)
  app.setNotFoundHandler(async (req, reply) => {
    if (
      req.url.startsWith('/api/') ||
      req.url.startsWith('/ws') ||
      req.url === '/healthz'
    ) {
      return reply.code(404).send({ error: 'Not found' });
    }
    const pathname = req.url.split('?')[0];
    // Televizyon kumandasıyla yazılan /Ekran, /ekran/ telefon uygulamasına düşmesin
    if (/^\/ekran\/*$/i.test(pathname) && pathname !== '/ekran') return reply.redirect('/ekran');
    const lastSegment = pathname.split('/').pop() || '';
    if (lastSegment.includes('.')) {
      console.log(`✗ Static dosya bulunamadı: ${req.url}`);
      return reply.code(404).send({ error: 'File not found' });
    }
    return reply.sendFile('index.html');
  });
  console.log(`✓ Frontend statik servisleniyor: ${frontendDistPath}`);
}

// ConfigService: BRY bilgilerini diskten okur veya .env fallback
const configService = new ConfigService(join(DATA_DIR, 'config.json'));
const initialConfig = await configService.load();

// AuthService: LAN auth (pair-code + device tokens). Localhost bypass eder.
const authService = new AuthService(join(DATA_DIR, 'devices.json'));
await authService.load();

// Veli ekranı (girişteki televizyon): açık/kapalı ve ekranların kendi izni
const screenAccess = new ScreenAccess(join(DATA_DIR, 'screen.json'));
await screenAccess.load();

// LicenseGate: abonelik geçersizken telefonları ve veli ekranını kapatır.
// Bilgisayardaki uygulamayı etkilemez.
const licenseGate = new LicenseGate(join(DATA_DIR, 'license.json'));
await licenseGate.load();

// Adapter — config olmasa bile yaratılabilir, sadece kullanıma hazır olmaz
const adapter = new InnovaBryAdapter({
  baseUrl: initialConfig?.baseUrl ?? '',
  username: initialConfig?.username ?? '',
  password: initialConfig?.password ?? '',
});
const cache = new CacheService(adapter);
// "Saymaya devam et": çıkmış görünen öğrencinin elle sürdürülen sayımı
const keepCounting = new KeepCounting(join(DATA_DIR, 'keep-counting.json'));
await keepCounting.load();
const presence = new PresenceService(adapter, cache, keepCounting);
const polling = new PollingService(adapter, cache);

polling.on('error', (err) => app.log.warn({ err: err?.message }, 'polling error'));
polling.on('newActivity', (e) => {
  // Bildirim WebSocket üzerinden gönderiliyor (routes/index.ts).
  // Burada sadece log; push notification yok — telefon kurum WiFi'sinde
  // Notification API ile yerel olarak gösteriyor.
  const name = e.individual?.full_name ?? e.activity.individual_uuid.slice(0, 8);
  app.log.info(
    `🔔 ${e.activity.activity_type === 'entry' ? '→' : '←'} ${name} @ ${e.activity.activity_time}`,
  );
});

// Setup wizard'ın kullanması için yardımcı: config kaydedilince polling başlat
const onConfigured = () => {
  const cfg = configService.get();
  if (!cfg) return;
  adapter.updateConfig({
    baseUrl: cfg.baseUrl,
    username: cfg.username,
    password: cfg.password,
  });
  // Cache'i temizle (eski kuruma ait veriler varsa gitsin)
  cache.invalidateActivities();
  if (!polling.isRunning()) {
    polling.start();
    app.log.info('✓ Polling başladı (yeni config)');
  }
};

await registerRoutes(app, {
  adapter,
  cache,
  presence,
  keepCounting,
  polling,
  configService,
  authService,
  screenAccess,
  screenPageVersion,
  licenseGate,
  onConfigured,
});

// ─── Start ──────────────────────────────────────────────────
// Port fallback: 8787 başka bir yazılım tarafından kullanılıyorsa (EADDRINUSE)
// sıradaki boş portu dene. Aksi halde backend sessizce hiç açılmaz = kullanıcı
// "uygulama çalışmıyor" der, en sinir bozucu destek tipi. Bulunan portu
// process.env.PORT'a yaz ki /api/network/info ve telefon eşleme URL'i doğru olsun.
async function listenWithFallback(): Promise<number> {
  for (let i = 0; i < MAX_PORT_TRIES; i++) {
    const tryPort = BASE_PORT + i;
    try {
      await app.listen({ port: tryPort, host: '0.0.0.0' });
      return tryPort;
    } catch (err: any) {
      if (err?.code === 'EADDRINUSE' && i < MAX_PORT_TRIES - 1) {
        app.log.warn(`⚠ Port ${tryPort} dolu, ${tryPort + 1} deneniyor...`);
        continue;
      }
      throw err;
    }
  }
  throw new Error(`Boş port bulunamadı (${BASE_PORT}–${BASE_PORT + MAX_PORT_TRIES - 1})`);
}

try {
  const PORT = await listenWithFallback();
  // Gerçekte bağlanılan portu env'e yaz — diğer servisler (network/info) bunu okur
  process.env.PORT = String(PORT);
  // Tauri/teşhis için port dosyasına da yaz (best-effort)
  try {
    writeFileSync(join(DATA_DIR, '.port'), String(PORT), 'utf8');
  } catch {/* yazılamadıysa sorun değil */}

  if (PORT !== BASE_PORT) {
    app.log.warn(`ℹ Varsayılan port ${BASE_PORT} doluydu; ${PORT} portunda çalışıyor.`);
  }
  app.log.info(`✓ Hazır. Telefondan: http://<bilgisayarınızın-IP>:${PORT}/`);
  app.log.info(`📲 Bildirim: yerel ağ (Notification API)`);
  app.log.info(`🔐 Şifre saklama: ${configService.describeSecretStore()}`);
  app.log.info(`🔑 LAN auth: pair-code (kayıtlı cihaz: ${authService.tokenCount()})`);

  if (initialConfig) {
    polling.start();
    app.log.info(`✓ BRY yapılandırılmış: ${initialConfig.baseUrl}`);
    app.log.info(`✓ Polling başladı`);
  } else {
    app.log.warn('⚠ BRY yapılandırılmamış — kullanıcı setup yapana kadar polling beklemede');
  }
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

const shutdown = async () => {
  app.log.info('Kapatılıyor...');
  polling.stop();
  await app.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
