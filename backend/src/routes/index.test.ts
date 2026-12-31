import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import Fastify from 'fastify';
import websocket from '@fastify/websocket';
import { registerRoutes } from './index.js';
import { InnovaBryAdapter } from '../adapters/innova.js';
import { CacheService } from '../services/cache.js';
import { PresenceService } from '../services/presence.js';
import { PollingService } from '../services/polling.js';
import { AuthService } from '../services/auth.js';
import { ScreenAccess } from '../services/screenAccess.js';
import { LicenseGate } from '../services/licenseGate.js';
import { KeepCounting } from '../services/keepCounting.js';
import { startFakeBkds } from '../test-support/fake-bkds.js';

async function setup(
  t: TestContext,
  wsHeartbeatMs?: number,
  adapterOpts?: ConstructorParameters<typeof InnovaBryAdapter>[1],
) {
  const bkds = await startFakeBkds({ people: 3 });
  const adapter = new InnovaBryAdapter({ baseUrl: bkds.url, username: 'u', password: 'p' }, adapterOpts);
  const cache = new CacheService(adapter);
  const polling = new PollingService(adapter, cache, 20, 20);
  polling.on('error', () => {});
  const dataDir = await mkdtemp(join(tmpdir(), 'brytakip-test-'));
  const authService = new AuthService(join(dataDir, 'devices.json'));
  const licenseGate = new LicenseGate(join(dataDir, 'license.json'));
  const keepCounting = new KeepCounting(join(dataDir, 'keep-counting.json'));
  const app = Fastify();
  await app.register(websocket);
  await registerRoutes(app, {
    adapter,
    cache,
    presence: new PresenceService(adapter, cache, keepCounting),
    keepCounting,
    polling,
    // Gerçek ConfigService macOS Keychain'e dokunur; test ona hiç yaklaşmasın
    configService: { isConfigured: () => true, publicInfo: () => null } as any,
    authService,
    screenAccess: new ScreenAccess(join(dataDir, 'screen.json')),
    screenPageVersion: 'test',
    licenseGate,
    onConfigured: () => {},
    wsHeartbeatMs,
  });
  await app.ready();
  t.after(async () => {
    polling.stop();
    await app.close();
    await bkds.close();
    await rm(dataDir, { recursive: true, force: true, maxRetries: 3 });
  });
  return { bkds, polling, app, authService, licenseGate };
}

/** WS bağlan, gelen mesajları biriktir; `until` sağlanınca döner. */
async function openWs(app: any, url = '/ws', remoteAddress = '127.0.0.1') {
  const messages: any[] = [];
  const ws = await app.injectWS(url, { socket: { remoteAddress } }, {
    onInit: (s: any) => s.on('message', (d: Buffer) => messages.push(JSON.parse(d.toString()))),
  });
  const until = async (pred: (m: any) => boolean) => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const hit = messages.find(pred);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 5));
    }
    assert.fail(`beklenen mesaj gelmedi; gelenler: ${JSON.stringify(messages)}`);
  };
  return { ws, messages, until };
}

test('toplu listelerde engel kodu telefona gönderilmez', async (t) => {
  const { app, bkds, polling } = await setup(t);

  for (const url of ['/api/individuals-catalog?days=1', '/api/snapshot']) {
    const res = await app.inject(url);
    assert.equal(res.statusCode, 200);
    assert.ok(res.body.includes(bkds.individuals[0].full_name), `${url} kişi taşımıyor`);
    assert.ok(!res.body.includes('ENGEL-'), `${url} engel kodu sızdırıyor`);
  }

  const { until, ws } = await openWs(app);
  polling.start();
  await until((m) => m.type === 'snapshotReady');
  bkds.addActivity(bkds.individuals[0].uuid, 'exit');
  const msg = await until((m) => m.type === 'newActivity');
  assert.equal(msg.payload.individual.full_name, bkds.individuals[0].full_name);
  assert.ok(!JSON.stringify(msg).includes('ENGEL-'), 'canlı mesaj engel kodu sızdırıyor');
  ws.terminate();
});

test('engel kodu kişi detayında ve raporda durmaya devam eder', async (t) => {
  const { app, bkds } = await setup(t);
  const detail = await app.inject(`/api/individuals/${bkds.individuals[0].uuid}/activities`);
  assert.equal(detail.json().individual.disability_code, 'ENGEL-0001');
  const csv = await app.inject('/api/daily-report');
  assert.ok(csv.body.includes('ENGEL-0001'));
});

test('telefon bağlanır bağlanmaz BKDS durumunu öğrenir', async (t) => {
  const { app } = await setup(t);
  const { until, ws } = await openWs(app);
  assert.equal((await until((m) => m.type === 'status')).payload.online, true);
  ws.terminate();
});

test('BKDS düşünce bağlı telefona haber gider', async (t) => {
  const { app, bkds, polling } = await setup(t);
  const { until, ws } = await openWs(app);
  polling.start();
  await until((m) => m.type === 'snapshotReady');
  bkds.mode = 'down';
  const msg = await until((m) => m.type === 'status' && !m.payload.online);
  assert.ok(msg.payload.lastSuccessAt);
  ws.terminate();
});

test('hareket olmasa da bağlantı düzenli yoklanır', async (t) => {
  const { app } = await setup(t, 20);
  const { messages, ws } = await openWs(app);
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(messages.filter((m) => m.type === 'status').length >= 3);
  ws.terminate();
});

test('elle yenileme başarılı olunca kesinti uyarısı beklemeden kalkar', async (t) => {
  const { app, bkds, polling } = await setup(t);
  bkds.mode = 'down';
  polling.start();
  while (polling.getBryStatus().online) await new Promise((r) => setTimeout(r, 5));
  // Bekleme uzasın diye birkaç hata daha biriksin
  while (polling.getStats().consecutiveErrors < 5) await new Promise((r) => setTimeout(r, 5));
  bkds.mode = 'up';
  assert.equal((await app.inject('/api/snapshot')).statusCode, 200);
  const deadline = Date.now() + 300; // sıradaki kendi denemesi 640ms sonra olurdu
  while (!polling.getBryStatus().online && Date.now() < deadline) await new Promise((r) => setTimeout(r, 5));
  assert.equal(polling.getBryStatus().online, true);
});

// ─── Yabancı siteler ────────────────────────────────────────
// Kurum bilgisayarındaki tarayıcı da 127.0.0.1'den bağlanır; açtığı herhangi bir
// site uygulamayla konuşabilmemeli. `inject` isteği 127.0.0.1'den gelmiş sayılır.

const HOST = 'localhost:8787';
const FOREIGN_ORIGINS = [
  'https://ornek.com',
  'http://ornek.com:8787',
  'http://localhost.ornek.com',
  'http://tauri.localhost.ornek.com',
  'http://192.168.1.77:8787', // ağdaki başka bir cihaz
  'null', // sandbox iframe, file://
];

/** WebSocket bağlantısı kurulabildi mi? Kurulamadıysa HTTP cevap kodu. */
async function wsResult(app: any, headers: object, url = '/ws', remoteAddress = '127.0.0.1') {
  try {
    let result!: Promise<string | number>;
    const ws = await app.injectWS(url, { socket: { remoteAddress }, headers }, {
      onInit: (s: any) => {
        result = new Promise((r) => {
          s.once('message', () => r('açıldı'));
          s.once('close', r);
        });
      },
    });
    const outcome = await result;
    // Sunucunun kapattığı bağlantı karşı tarafı 30 sn bekler, testi o kadar uzatır
    for (const client of app.websocketServer.clients) client.terminate();
    ws.terminate();
    return outcome;
  } catch (err: any) {
    return Number(/response: (\d+)/.exec(err.message)?.[1]);
  }
}

test('yabancı site bilgisayardaki uygulamadan veri okuyamaz', async (t) => {
  const { app, bkds } = await setup(t);
  for (const origin of FOREIGN_ORIGINS) {
    for (const url of ['/api/snapshot', '/%61pi/snapshot', '/api/daily-report', '/healthz']) {
      const res = await app.inject({ url, headers: { host: HOST, origin } });
      assert.equal(res.statusCode, 403, `${origin} ${url}`);
      assert.equal(res.headers['access-control-allow-origin'], undefined, `${origin} ${url}`);
      assert.ok(!res.body.includes(bkds.individuals[0].full_name), `${origin} ${url}`);
    }
  }
});

test('yabancı site bilgisayardaki uygulamaya işlem yaptıramaz', async (t) => {
  const { app } = await setup(t);
  const code = async () => (await app.inject('/api/auth/pair-code')).json().code;
  const before = await code();
  for (const origin of FOREIGN_ORIGINS) {
    const headers = { host: HOST, origin };
    // Gövdesiz POST tarayıcıda ön istek olmadan gider
    const post = await app.inject({ method: 'POST', url: '/api/auth/rotate-pair-code', headers });
    assert.equal(post.statusCode, 403, origin);
    const preflight = await app.inject({
      method: 'OPTIONS',
      url: '/api/setup/save',
      headers: { ...headers, 'access-control-request-method': 'POST' },
    });
    assert.equal(preflight.statusCode, 403, origin);
    assert.equal(preflight.headers['access-control-allow-origin'], undefined, origin);
  }
  assert.equal(await code(), before);
});

test('yabancı site canlı bağlantı kuramaz', async (t) => {
  const { app } = await setup(t);
  for (const origin of FOREIGN_ORIGINS) {
    assert.equal(await wsResult(app, { host: HOST, origin }), 403, origin);
  }
});

test('127.0.0.1e yönlendirilmiş yabancı alan adı reddedilir (DNS rebinding)', async (t) => {
  const { app } = await setup(t);
  for (const host of ['ornek.com:8787', 'localhost.ornek.com:8787', '127.0.0.1.ornek.com', 'kurum.local.ornek.com']) {
    // Tarayıcı aynı kaynağa giden GET'te Origin göndermez
    for (const headers of [{ host }, { host, origin: `http://${host}` }]) {
      assert.equal((await app.inject({ url: '/api/snapshot', headers })).statusCode, 403, host);
      assert.equal(await wsResult(app, headers), 403, host);
    }
  }
});

test('uygulamanın penceresi ve geliştirme sunucusu çalışmaya devam eder', async (t) => {
  const { app } = await setup(t);
  for (const origin of [
    'tauri://localhost', // macOS penceresi
    'http://tauri.localhost', // Windows penceresi
    'https://tauri.localhost',
    'http://localhost:3000', // geliştirme sunucusu
    'http://localhost:3001',
    'http://127.0.0.1:3000',
    'http://localhost:8787', // bilgisayardaki tarayıcı
    'http://127.0.0.1:8787',
  ]) {
    const headers = { host: HOST, origin };
    const get = await app.inject({ url: '/api/snapshot', headers });
    assert.equal(get.statusCode, 200, origin);
    assert.equal(get.headers['access-control-allow-origin'], origin);

    const post = await app.inject({ method: 'POST', url: '/api/auth/rotate-pair-code', headers });
    assert.equal(post.statusCode, 200, origin);

    const preflight = await app.inject({
      method: 'OPTIONS',
      url: '/api/setup/save',
      headers: {
        ...headers,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    });
    assert.equal(preflight.statusCode, 204, origin);
    assert.equal(preflight.headers['access-control-allow-origin'], origin);
    assert.equal(preflight.headers['access-control-allow-headers'], 'content-type');

    assert.equal(await wsResult(app, headers), 'açıldı', origin);
  }
  // Fotoğraf (<img>) isteği penceredeyken bile Origin taşımaz
  assert.equal((await app.inject({ url: '/api/snapshot', headers: { host: HOST } })).statusCode, 200);
});

test('telefon bilgisayarın IP adresi ya da yerel adıyla bağlanmaya devam eder', async (t) => {
  const { app } = await setup(t);
  const remoteAddress = '192.168.1.50';
  const { code } = (await app.inject('/api/auth/pair-code')).json();

  for (const host of ['192.168.1.10:8787', '10.0.0.5:8788', '[fe80::1]:8787', 'kurum-mac.local:8787', 'desktop-ab12:8787']) {
    const headers = { host, origin: `http://${host}` };
    const pair = await app.inject({
      method: 'POST', url: '/api/auth/pair', remoteAddress, headers, payload: { code },
    });
    assert.equal(pair.statusCode, 200, host);
    const { token } = pair.json();

    // Aynı kaynağa giden GET Origin taşımaz; taşısa da geçmeli
    for (const h of [headers, { host }]) {
      const res = await app.inject({
        url: '/api/snapshot', remoteAddress, headers: { ...h, authorization: `Bearer ${token}` },
      });
      assert.equal(res.statusCode, 200, host);
    }
    assert.equal(await wsResult(app, headers, `/ws?token=${token}`, remoteAddress), 'açıldı', host);
    // İzinli kaynak eşleştirmenin yerine geçmez
    assert.equal((await app.inject({ url: '/api/snapshot', remoteAddress, headers })).statusCode, 401, host);
    assert.equal(await wsResult(app, headers, '/ws', remoteAddress), 1008, host);
  }
});

test('kişinin hareketleri istenen günden gelir', async (t) => {
  const { app, bkds } = await setup(t);
  const day = (offset: number) =>
    new Date(Date.now() - offset * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
  const [today, yesterday] = [day(0), day(1)];
  const { uuid } = bkds.addPerson();
  bkds.addActivity(uuid, 'exit', `${yesterday}T10:59:28+03:00`);
  bkds.addActivity(uuid, 'entry', `${yesterday}T12:36:30+03:00`);
  bkds.addActivity(uuid, 'entry', `${today}T00:00:01+03:00`);

  const times = async (query: string) => {
    const res = await app.inject(`/api/individuals/${uuid}/activities${query}`);
    return res.json().activities.map((a: any) => a.activity_time);
  };
  assert.deepEqual((await times(`?date=${yesterday}`)).sort(), [
    `${yesterday}T10:59:28+03:00`,
    `${yesterday}T12:36:30+03:00`,
  ]);
  assert.deepEqual(await times(''), [`${today}T00:00:01+03:00`]);
  assert.deepEqual(await times(`?date=${today}`), [`${today}T00:00:01+03:00`]);

  const bad = await app.inject(`/api/individuals/${uuid}/activities?date=dun`);
  assert.equal(bad.statusCode, 400);
});

test('geçmiş günde tek okuması olana günlük rapor ders yazmaz', async (t) => {
  const { app, bkds } = await setup(t);
  const yesterday = new Date(Date.now() - 86_400_000)
    .toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
  const { uuid } = bkds.addPerson();
  bkds.addActivity(uuid, 'entry', `${yesterday}T09:00:00+03:00`);

  const csv = (await app.inject(`/api/daily-report?date=${yesterday}`)).body;
  const row = csv.split('\n').find((r) => r.includes(',09:00,'))!;
  assert.deepEqual(row.split(',').slice(4, 8), ['09:00', '', '0', '0']); // giriş, çıkış, süre, ders
});

test('adresi kodlayarak yazmak izin denetimini aşmaz', async (t) => {
  const { app } = await setup(t);
  const remoteAddress = '192.168.1.55'; // eşleştirilmemiş cihaz
  for (const url of ['/api/snapshot', '/%61pi/snapshot', '/%61pi/daily-report', '/ap%69/individuals-catalog?days=1']) {
    assert.equal((await app.inject({ url, remoteAddress })).statusCode, 401, url);
  }
  for (const url of ['/api/auth/pair-code', '/%61pi/auth/pair-code', '/api/%61uth/pair-code', '/%61pi/diagnostics']) {
    assert.equal((await app.inject({ url, remoteAddress })).statusCode, 403, url);
  }
  const save = await app.inject({
    method: 'POST', url: '/%61pi/setup/save', remoteAddress,
    payload: { baseUrl: 'http://x', username: 'u', password: 'p' },
  });
  assert.equal(save.statusCode, 403);
});

test('kurulumda Mac engeli ekrana kadar ulaşır', async (t) => {
  const { app } = await setup(t, undefined, { isMacNetworkBlock: () => true });
  const res = await app.inject({
    method: 'POST',
    url: '/api/setup/save',
    payload: { baseUrl: 'http://127.0.0.1:1', username: 'u', password: 'p' },
  });
  assert.equal(res.statusCode, 400);
  assert.equal(res.json().macBlocked, true);
});

// ─── Abonelik engeli ────────────────────────────────────────

const PHONE_IP = '192.168.1.50';

/** Eşleşmiş telefon gibi istek atar. */
function pairPhone(app: any, authService: AuthService) {
  const token = authService.verifyCodeAndIssueToken(authService.getCurrentPairCode())!;
  const phone = (url: string, opts: object = {}) =>
    app.inject({ url, remoteAddress: PHONE_IP, headers: { authorization: `Bearer ${token}` }, ...opts });
  return { token, phone };
}

/** Bilgisayardaki pencere gibi lisans sonucunu bildirir. */
const reportLicense = (app: any, payload: object) =>
  app.inject({ method: 'POST', url: '/api/license/report', payload });

function dataUrls(uuid: string): string[] {
  return [
    '/api/snapshot',
    '/api/daily-report',
    '/api/monthly-report',
    '/api/individuals-catalog?days=1',
    '/api/weekly-comparison',
    '/api/calendar/month',
    `/api/calendar/individual/${uuid}`,
    `/api/individuals/${uuid}`,
    `/api/individuals/${uuid}/activities`,
    '/api/manual-matches',
  ];
}

test('abonelik engelinde telefon hiçbir uçtan veri alamaz, açılınca aynı eşleşmeyle alır', async (t) => {
  const { app, bkds, authService } = await setup(t);
  const { phone } = pairPhone(app, authService);
  const urls = dataUrls(bkds.individuals[0].uuid);
  for (const url of urls) assert.equal((await phone(url)).statusCode, 200, url);

  assert.equal((await reportLicense(app, { result: 'refused', revoked: true })).statusCode, 200);
  for (const url of [...urls, '/api/photos/a_roi/2026/1/1/b.jpg']) {
    const res = await phone(url);
    assert.equal(res.statusCode, 402, url); // 401 olursa telefon eşleşmesini siler
    assert.match(res.json().error, /aboneliği aktif değil/, url);
    assert.ok(!res.body.includes('ÖRN'), url);
  }

  await reportLicense(app, { result: 'valid', paidUntil: null });
  for (const url of urls) assert.equal((await phone(url)).statusCode, 200, url);
});

test('abonelik engeli bilgisayarın kendisini ve eşleştirmeyi kapatmaz', async (t) => {
  const { app, bkds, authService } = await setup(t);
  await reportLicense(app, { result: 'refused', revoked: true });
  for (const url of dataUrls(bkds.individuals[0].uuid)) {
    assert.equal((await app.inject(url)).statusCode, 200, url);
  }
  const { phone } = pairPhone(app, authService);
  assert.equal((await phone('/api/setup/status')).statusCode, 200);
  const unpaired = await app.inject({ url: '/api/snapshot', remoteAddress: PHONE_IP });
  assert.equal(unpaired.statusCode, 401);
});

test('lisans sonucunu yalnız bilgisayar bildirebilir', async (t) => {
  const { app, authService, licenseGate } = await setup(t);
  const { phone } = pairPhone(app, authService);
  await reportLicense(app, { result: 'refused', revoked: true });
  const res = await phone('/api/license/report', { method: 'POST', payload: { result: 'valid', paidUntil: null } });
  assert.equal(res.statusCode, 403);
  assert.equal(licenseGate.isBlocked(), true);
});

test('lisans bildirimi telefonların kapanma anını döner', async (t) => {
  const { app } = await setup(t);
  const before = Date.now();
  const soon = (await reportLicense(app, { result: 'refused', revoked: false })).json();
  assert.equal(soon.phonesBlocked, false);
  const wait = Date.parse(soon.phonesCloseAt) - before;
  assert.ok(Math.abs(wait - 3 * 86_400_000) < 5000, String(wait));
  const now = (await reportLicense(app, { result: 'refused', revoked: true })).json();
  assert.equal(now.phonesBlocked, true);
});

test('anlaşılmayan lisans bildirimi yok sayılır', async (t) => {
  const { app, licenseGate } = await setup(t);
  for (const payload of [{}, { result: 'kapat' }, { result: null }]) {
    assert.equal((await reportLicense(app, payload)).statusCode, 400);
  }
  assert.equal(licenseGate.phonesCloseAt(), null);
});

test('abonelik engelinde canlı bağlantı giriş-çıkış göndermez, durumu bildirir', async (t) => {
  const { app, bkds, polling, authService } = await setup(t, 20);
  const { token } = pairPhone(app, authService);
  const phone = await openWs(app, `/ws?token=${token}`, PHONE_IP);
  const desk = await openWs(app);
  await phone.until((m) => m.type === 'status' && m.licenseMessage === null);
  polling.start();
  await phone.until((m) => m.type === 'snapshotReady');

  await reportLicense(app, { result: 'refused', revoked: true });
  await phone.until((m) => m.type === 'status' && /aktif değil/.test(m.licenseMessage));
  phone.messages.length = 0;
  bkds.addActivity(bkds.individuals[0].uuid, 'exit');
  await desk.until((m) => m.type === 'newActivity');
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual([...new Set(phone.messages.map((m) => m.type))], ['status']);
  assert.ok(desk.messages.filter((m) => m.type === 'status').every((m) => m.licenseMessage === null));

  await reportLicense(app, { result: 'valid', paidUntil: null });
  await phone.until((m) => m.type === 'status' && m.licenseMessage === null);
  bkds.addActivity(bkds.individuals[1].uuid, 'exit');
  await phone.until((m) => m.type === 'newActivity');
  phone.ws.terminate();
  desk.ws.terminate();
});

test('telefondan basılan "saymaya devam et" bütün cihazlarda görünür, durdurulunca kalkar', async (t) => {
  const { app, bkds, authService } = await setup(t);
  const { phone } = pairPhone(app, authService);
  const { uuid } = bkds.individuals[0];
  const doubled = bkds.addActivity(uuid, 'exit'); // sahte sunucu 00:01'de giriş yazmıştı
  const look = async () => {
    const card = (await app.inject('/api/snapshot')).json().presence.find((p: any) => p.individual.uuid === uuid);
    const page = (await app.inject(`/api/individuals/${uuid}/activities`)).json();
    return [card.lastExit, card.isContinued, page.isContinued];
  };
  assert.deepEqual(await look(), [doubled.activity_time, false, false]);

  const { ws, messages, until } = await openWs(app);
  const url = `/api/individuals/${uuid}/keep-counting`;
  const res = await phone(url, { method: 'POST', payload: { activityUuid: doubled.uuid } });
  assert.equal(res.statusCode, 200);
  await until((m) => m.type === 'snapshotReady');
  assert.deepEqual(await look(), [null, true, true]);

  messages.length = 0;
  assert.equal((await phone(`${url}/stop`, { method: 'POST' })).statusCode, 200);
  await until((m) => m.type === 'snapshotReady');
  assert.deepEqual(await look(), [doubled.activity_time, false, false]);
  ws.terminate();
});

test('ekran eskiyken basılan düğme sonradan okunan gerçek çıkışı yok saymaz', async (t) => {
  const { app, bkds } = await setup(t);
  const { uuid } = bkds.individuals[0];
  const seen = bkds.addActivity(uuid, 'exit', new Date(Date.now() - 60_000).toISOString());
  const left = bkds.addActivity(uuid, 'exit');
  const res = await app.inject({
    method: 'POST', url: `/api/individuals/${uuid}/keep-counting`, payload: { activityUuid: seen.uuid },
  });
  assert.equal(res.statusCode, 200);
  const card = (await app.inject('/api/snapshot')).json().presence.find((p: any) => p.individual.uuid === uuid);
  assert.deepEqual([card.lastExit, card.isContinued], [left.activity_time, false]);
});

test('kişinin bugün olmayan okuması üstünden sayım sürdürülemez', async (t) => {
  const { app, bkds } = await setup(t);
  const [ali, ayse] = bkds.individuals;
  const other = bkds.activities.get(ayse.uuid)![0].uuid;
  for (const payload of [{ activityUuid: other }, { activityUuid: 5 }, {}, undefined]) {
    const res = await app.inject({ method: 'POST', url: `/api/individuals/${ali.uuid}/keep-counting`, payload });
    assert.equal(res.statusCode, 404, JSON.stringify(payload));
    assert.equal(res.json().error, 'Okuma bulunamadı');
  }
});

test('eşleşmemiş ya da aboneliği bitmiş telefon sayımı değiştiremez', async (t) => {
  const { app, bkds, authService } = await setup(t);
  const { phone } = pairPhone(app, authService);
  const base = `/api/individuals/${bkds.individuals[0].uuid}/keep-counting`;
  for (const url of [base, `${base}/stop`]) {
    assert.equal((await app.inject({ method: 'POST', url, remoteAddress: PHONE_IP })).statusCode, 401, url);
  }
  await reportLicense(app, { result: 'refused', revoked: true });
  for (const url of [base, `${base}/stop`]) {
    assert.equal((await phone(url, { method: 'POST' })).statusCode, 402, url);
  }
});
