import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import websocket from '@fastify/websocket';
import { registerRoutes } from './index.js';
import { InnovaBryAdapter } from '../adapters/innova.js';
import { AuthService } from '../services/auth.js';
import { CacheService } from '../services/cache.js';
import { LicenseGate } from '../services/licenseGate.js';
import { PollingService } from '../services/polling.js';
import { PresenceService } from '../services/presence.js';
import { KeepCounting } from '../services/keepCounting.js';
import { ScreenAccess } from '../services/screenAccess.js';
import { startFakeBkds } from '../test-support/fake-bkds.js';

const LAN = '192.168.1.55';

async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'brytakip-ekran-'));
  const bkds = await startFakeBkds({ people: 3 });
  const adapter = new InnovaBryAdapter({ baseUrl: bkds.url, username: 'u', password: 'p' });
  const cache = new CacheService(adapter);
  const polling = new PollingService(adapter, cache, 20, 20);
  polling.on('error', () => {});
  const authService = new AuthService(join(dir, 'devices.json'));
  const licenseGate = new LicenseGate(join(dir, 'license.json'));
  const app = Fastify();
  await app.register(websocket);
  await registerRoutes(app, {
    adapter,
    cache,
    presence: new PresenceService(adapter, cache),
    keepCounting: new KeepCounting(join(dir, 'keep-counting.json')),
    polling,
    configService: { isConfigured: () => true } as any,
    authService,
    screenAccess: new ScreenAccess(join(dir, 'screen.json')),
    screenPageVersion: 'abc123',
    licenseGate,
    onConfigured: () => {},
  });
  await app.ready();
  t.after(async () => {
    polling.stop();
    await app.close();
    await bkds.close();
  });

  const get = (url: string, token?: string, remoteAddress = LAN) =>
    app.inject({ url, remoteAddress, headers: token ? { authorization: `Bearer ${token}` } : {} });
  const post = (url: string, payload: object = {}, remoteAddress = LAN) =>
    app.inject({ method: 'POST', url, payload, remoteAddress });
  /** Bilgisayardan açar, televizyonu eşler. */
  const pairScreen = async (): Promise<string> => {
    const { code } = (await post('/api/screen/enable', {}, '127.0.0.1')).json();
    return (await post('/api/screen/pair', { code })).json().token;
  };
  const untilOk = async (token?: string, remoteAddress = LAN) => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const body = (await get('/api/screen', token, remoteAddress)).json();
      if (body.ok) return body;
      await new Promise((r) => setTimeout(r, 5));
    }
    assert.fail('liste gelmedi');
  };
  return { app, bkds, polling, authService, licenseGate, get, post, pairScreen, untilOk };
}

test('eşlenen televizyon listeyi alır, eşlenmeyen alamaz', async (t) => {
  const { bkds, polling, get, post, pairScreen, untilOk } = await setup(t);
  const person = bkds.addPerson();
  bkds.addActivity(person.uuid, 'entry');
  const token = await pairScreen();
  polling.start();
  const body = await untilOk(token);
  assert.equal(body.version, 'abc123');
  assert.match(body.clock, /^\d\d:\d\d$/);
  assert.ok(body.rows.some((r: any) => r.name === person.full_name && r.type === 'entry'));

  const stranger = await get('/api/screen');
  assert.equal(stranger.statusCode, 401);
  assert.equal(stranger.json().needsPair, true);
  assert.equal((await get('/api/screen', 'uydurma')).statusCode, 401);
  assert.equal((await post('/api/screen/pair', { code: 'abcdef' })).statusCode, 401);
  assert.equal((await post('/api/screen/pair')).statusCode, 401);
});

test('televizyona kişiyi tanıtan bilgi gitmez', async (t) => {
  const { bkds, polling, pairScreen, untilOk } = await setup(t);
  const person = bkds.addPerson();
  person.identity_number = '*******7788'; // sahte TC adın sonuyla aynı bitmesin
  const act = bkds.addActivity(person.uuid, 'entry');
  act.uuid = 'okuma-1'; // sahte sunucu kayıt numarasını kişininkinden türetiyor
  act.roi_url = 'http://bkds/media/yuz.jpg';
  const token = await pairScreen();
  polling.start();
  const body = await untilOk(token);
  const row = body.rows.find((r: any) => r.id === 'okuma-1');
  assert.deepEqual(Object.keys(row).sort(), ['id', 'minutesAgo', 'name', 'time', 'type']);
  const text = JSON.stringify(body);
  for (const secret of [person.uuid, person.identity_number, person.birth_date, person.disability_code, 'yuz.jpg']) {
    assert.ok(!text.includes(secret), `${secret} sızıyor`);
  }
});

test('ekran izni başka hiçbir kapıyı açmaz', async (t) => {
  const { app, bkds, get, post, pairScreen } = await setup(t);
  const token = await pairScreen();
  const { uuid } = bkds.individuals[0];
  for (const url of [
    '/api/snapshot', '/%61pi/snapshot', `/api/individuals/${uuid}`, `/api/individuals/${uuid}/activities`,
    '/api/individuals-catalog', '/api/photos/yuz.jpg', '/api/daily-report', '/api/monthly-report',
  ]) {
    assert.equal((await get(url, token)).statusCode, 401, url);
    assert.equal((await get(`${url}${url.includes('?') ? '&' : '?'}token=${token}`)).statusCode, 401, `${url} ?token`);
  }
  assert.equal((await get('/api/screen/settings', token)).statusCode, 403);
  assert.equal((await post('/api/screen/enable')).statusCode, 403);
  assert.equal((await post('/api/screen/disable')).statusCode, 403);

  const ws = await app.injectWS(`/ws?token=${token}`, { socket: { remoteAddress: LAN } } as any);
  const code = await new Promise((r) => ws.on('close', r));
  // Sahte bağlantıda soket kendiliğinden kapanmaz; sunucu ucu yoksa 30 sn bekler
  for (const client of app.websocketServer.clients) client.terminate();
  ws.terminate();
  assert.equal(code, 1008);
});

test('telefon ve ekran kodları birbirinin yerine geçmez', async (t) => {
  const { authService, get, post } = await setup(t);
  const { code: screenCode } = (await post('/api/screen/enable', {}, '127.0.0.1')).json();
  let phoneCode = authService.getCurrentPairCode();
  while (phoneCode === screenCode) phoneCode = authService.forceRotateCode();

  assert.equal((await post('/api/auth/pair', { code: screenCode })).statusCode, 401);
  assert.equal((await post('/api/screen/pair', { code: phoneCode })).statusCode, 401);
  const { token } = (await post('/api/auth/pair', { code: phoneCode })).json();
  assert.equal((await get('/api/snapshot', token)).statusCode, 200);
  assert.equal((await get('/api/screen', token)).statusCode, 401);
});

test('kapalıyken kimse liste alamaz; kapatınca televizyonun izni ölür', async (t) => {
  const { polling, get, post, pairScreen, untilOk } = await setup(t);
  const closed = await get('/api/screen', undefined, '127.0.0.1');
  assert.equal(closed.statusCode, 403);
  assert.equal(closed.json().disabled, true);
  assert.equal((await post('/api/screen/pair', { code: '123456' })).statusCode, 403);
  const settings = (await get('/api/screen/settings', undefined, '127.0.0.1')).json();
  assert.deepEqual(settings, { enabled: false, code: null, expiresAt: null, activeScreens: 0 });

  const token = await pairScreen();
  polling.start();
  await untilOk(token);
  await post('/api/screen/disable', {}, '127.0.0.1');
  assert.equal((await get('/api/screen', token)).json().disabled, true);
  await post('/api/screen/enable', {}, '127.0.0.1');
  assert.equal((await get('/api/screen', token)).statusCode, 401);
});

test('bilgisayarın kendi ekranı kod istemez ve açık ekran sayılır', async (t) => {
  const { polling, get, post, pairScreen, untilOk } = await setup(t);
  await post('/api/screen/enable', {}, '127.0.0.1');
  polling.start();
  await untilOk(undefined, '127.0.0.1');
  await get('/api/screen', undefined, '127.0.0.1');
  const count = async () => (await get('/api/screen/settings', undefined, '127.0.0.1')).json().activeScreens;
  assert.equal(await count(), 1);
  await get('/api/screen', await pairScreen());
  assert.equal(await count(), 2);
});

test('abonelik engelinde veli ekranı da liste göstermez, açılınca aynı izinle sürer', async (t) => {
  const { bkds, polling, licenseGate, get, pairScreen, untilOk } = await setup(t);
  const person = bkds.addPerson();
  bkds.addActivity(person.uuid, 'entry');
  const token = await pairScreen();
  polling.start();
  await untilOk(token);

  await licenseGate.report({ result: 'refused', revoked: true });
  // Ağdaki televizyon ve bilgisayara kabloyla bağlı ekran
  for (const [ekranToken, ip] of [[token, LAN], [undefined, '127.0.0.1']] as const) {
    const res = await get('/api/screen', ekranToken, ip);
    assert.equal(res.statusCode, 200, ip); // 401 olursa televizyon yeniden kod ister
    assert.deepEqual([res.json().ok, res.json().rows], [false, []], ip);
    assert.doesNotMatch(res.body, /abonelik|lisans/i, ip); // velilere abonelikten söz edilmez
  }
  assert.equal((await get('/api/screen')).statusCode, 401);

  await licenseGate.report({ result: 'valid', paidUntil: null });
  await untilOk(token);
  await untilOk(undefined, '127.0.0.1');
});

test('yabancı site veli ekranını okuyamaz, açıp kapatamaz; televizyonun kendisi eşlenir', async (t) => {
  const { app, bkds, polling, get, post, pairScreen, untilOk } = await setup(t);
  const { full_name } = bkds.addPerson();
  bkds.addActivity(bkds.individuals.at(-1)!.uuid, 'entry');
  const token = await pairScreen();
  polling.start();
  await untilOk(token);

  const foreign = { host: 'localhost:8787', origin: 'https://ornek.com' };
  const read = await app.inject({ url: '/api/screen', headers: foreign });
  assert.equal(read.statusCode, 403);
  assert.ok(!read.body.includes(full_name));
  const close = await app.inject({ method: 'POST', url: '/api/screen/disable', headers: foreign });
  assert.equal(close.statusCode, 403);
  assert.equal((await get('/api/screen', token)).statusCode, 200);

  const { code } = (await get('/api/screen/settings', undefined, '127.0.0.1')).json();
  const tv = await app.inject({
    method: 'POST', url: '/api/screen/pair', remoteAddress: LAN, payload: { code },
    headers: { host: '192.168.1.10:8787', origin: 'http://192.168.1.10:8787' },
  });
  assert.equal(tv.statusCode, 200);
  assert.equal((await post('/api/screen/disable', {}, '127.0.0.1')).statusCode, 200);
});
