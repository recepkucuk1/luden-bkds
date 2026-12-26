import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { InnovaBryAdapter } from '../adapters/innova.js';
import { CacheService } from './cache.js';
import { PollingService } from './polling.js';
import { PresenceService } from './presence.js';
import { ScreenFeed, dayReadings, screenRows, type Reading } from './screenFeed.js';
import { startFakeBkds } from '../test-support/fake-bkds.js';

const at = (hhmm: string) => `2026-12-24T${hhmm}:00+03:00`;
const ms = (hhmm: string) => Date.parse(at(hhmm));

/** Kısa yazım: ['ali', 'entry', '14:02']. Adı "p" ile başlayanlar personel. */
function snapshot(...reads: Array<[string, 'entry' | 'exit', string]>): any {
  const people = [...new Set(reads.map(([who]) => who))];
  return {
    presence: people.map((uuid) => ({ individual: { uuid, individual_type: uuid.startsWith('p') ? 2 : 1 } })),
    // Gerçek listede en yeni üsttedir
    recentActivities: reads
      .map(([who, type, time], i) => ({
        activity: { uuid: `o${i}`, individual_uuid: who, activity_type: type, activity_time: at(time) },
        individual: { uuid: who, full_name: `${who.toUpperCase()}****` },
      }))
      .sort((a, b) => b.activity.activity_time.localeCompare(a.activity.activity_time)),
  };
}
/** Okumalar eskiden yeniye: ["14:02 entry", ...] */
const seen = (...reads: Parameters<typeof snapshot>) =>
  dayReadings(snapshot(...reads))
    .sort((a, b) => a.at - b.at)
    .map((r) => `${new Date(r.at + 3 * 3600_000).toISOString().slice(11, 16)} ${r.type}`);

test('personel ekranda görünmez', () => {
  const readings = dayReadings(snapshot(['ali', 'entry', '14:00'], ['pelin', 'entry', '14:01']));
  assert.deepEqual(readings.map((r) => r.name), ['ALI****']);
});

test('günün ilk okuması kamera "çıkış" dese de giriştir', () => {
  assert.deepEqual(seen(['ali', 'exit', '14:00']), ['14:00 entry']);
});

test('giriş, çıkış ve yeniden giriş kameranın yönüyle yazılır', () => {
  assert.deepEqual(
    seen(['ali', 'entry', '10:00'], ['ali', 'exit', '10:45'], ['ali', 'entry', '14:00']),
    ['10:00 entry', '10:45 exit', '14:00 entry'],
  );
});

test('yön bir öncekiyle aynıysa yazılmaz, sonrakinde yine kameraya bakılır', () => {
  assert.deepEqual(
    seen(['ali', 'entry', '10:00'], ['ali', 'entry', '10:45'], ['ali', 'exit', '11:30']),
    ['10:00 entry', '10:45 null', '11:30 exit'],
  );
});

test('kapıda 5 dakika içindeki tekrar okumalar gösterilmez', () => {
  assert.deepEqual(
    seen(['ali', 'entry', '10:00'], ['ali', 'exit', '10:01'], ['ali', 'entry', '10:04'], ['ali', 'exit', '10:05']),
    ['10:00 entry', '10:05 exit'],
  );
});

test('kişiler birbirinin yönünü ve tekrarını etkilemez', () => {
  assert.deepEqual(
    seen(['ali', 'entry', '10:00'], ['can', 'exit', '10:01']),
    ['10:00 entry', '10:01 entry'],
  );
});

const reading = (id: string, hhmm: string): Reading => ({ id, person: id, name: id, type: 'entry', at: ms(hhmm) });

test('son 30 dakika görünür, en yeni üstte', () => {
  const rows = screenRows([reading('eski', '13:29'), reading('sınır', '13:30'), reading('yeni', '13:58')], ms('14:00'));
  assert.deepEqual(rows, [
    { id: 'yeni', name: 'yeni', type: 'entry', time: '13:58', minutesAgo: 2 },
    { id: 'sınır', name: 'sınır', type: 'entry', time: '13:30', minutesAgo: 30 },
  ]);
});

test('en fazla 9 satır gider, en yeniler kalır', () => {
  const many = Array.from({ length: 12 }, (_, i) => reading(`k${i}`, `13:${40 + i}`));
  const rows = screenRows(many, ms('14:00'));
  assert.equal(rows.length, 9);
  assert.equal(rows[0].id, 'k11');
  assert.equal(rows[8].id, 'k3');
});

test('BKDS saati bilgisayardan ileriyse kayıt kaybolmaz', () => {
  assert.equal(screenRows([reading('a', '14:03')], ms('14:00'))[0].minutesAgo, 0);
});

/** BKDS'nin verdiği cevaplar elle yazılmış bir ekran listesi. */
function scriptedFeed(first: any) {
  const state = { next: first };
  const polling: any = {
    on: () => {},
    hurry: () => {},
    getStats: () => ({ currentDelayMs: 5000 }),
    getBryStatus: () => ({ online: true, lastSuccessAt: new Date(Date.now() + 60 * 60_000).toISOString() }),
  };
  const feed = new ScreenFeed({ getSnapshot: async () => state.next }, polling, () => true);
  /** Yenileme arka planda yapılır; sonucunu görmek için ikinci kez okunur. */
  const names = async (secondsLater: number) => {
    await feed.read(Date.now() + secondsLater * 1000);
    await new Promise((r) => setImmediate(r));
    const { ok, rows } = await feed.read(Date.now() + secondsLater * 1000);
    return ok ? rows.map((r) => r.name).sort() : null;
  };
  return { state, names };
}
const todaySnapshot = (missing: string[], ...people: string[]) => {
  const snap = snapshot(...people.map((who): [string, 'entry', string] => [who, 'entry', '00:00']));
  for (const r of snap.recentActivities) r.activity.activity_time = new Date(Date.now() - 60_000).toISOString();
  return { ...snap, missing };
};

test('bir kişinin kaydı alınamazsa önceki satırı ekranda kalır, diğerleri yenilenir', async () => {
  const { state, names } = scriptedFeed(todaySnapshot([], 'ali', 'can'));
  assert.deepEqual(await names(0), ['ALI****', 'CAN****']);
  state.next = todaySnapshot(['ali'], 'can', 'ela');
  assert.deepEqual(await names(31), ['ALI****', 'CAN****', 'ELA****']);
  state.next = todaySnapshot([], 'can', 'ela');
  assert.deepEqual(await names(31), ['CAN****', 'ELA****'], 'kayıt alınınca eskisi tutulmaz');
});

test('hiç kimsenin kaydı alınamıyorsa "okunan olmadı" denmez, bilgi yok denir', async () => {
  const { state, names } = scriptedFeed(todaySnapshot(['ali', 'can']));
  assert.equal(await names(0), null);
  state.next = todaySnapshot([], 'ali');
  assert.deepEqual(await names(31), ['ALI****']);
  state.next = todaySnapshot(['ali']);
  assert.deepEqual(await names(31), ['ALI****'], 'eldeki liste iki dakika geçerli');
  assert.equal(await names(125), null);
});

// ─── Tazeleme (sahte BKDS ile) ─────────────────────────────

async function setup(t: TestContext) {
  const bkds = await startFakeBkds({ people: 3 });
  const adapter = new InnovaBryAdapter({ baseUrl: bkds.url, username: 'u', password: 'p' });
  const cache = new CacheService(adapter);
  const polling = new PollingService(adapter, cache, 20, 20);
  polling.on('error', () => {});
  const presence = new PresenceService(adapter, cache);
  const state = { active: true, snapshots: 0 };
  const feed = new ScreenFeed(
    { getSnapshot: (o) => (state.snapshots++, presence.getSnapshot(o)) },
    polling,
    () => state.active,
  );
  t.after(async () => {
    polling.stop();
    await bkds.close();
  });
  return { bkds, polling, feed, state };
}
async function until(what: string, check: () => Promise<boolean> | boolean) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.fail(`olmadı: ${what}`);
}

test('yeni okuma ekrana kendiliğinden düşer', async (t) => {
  const { bkds, polling, feed } = await setup(t);
  assert.deepEqual(await feed.read(), { ok: false, rows: [] }, 'BKDS okunmadan bilgi yoktur');
  polling.start();
  await until('bilgi geldi', async () => (await feed.read()).ok);

  const person = bkds.addPerson();
  bkds.addActivity(person.uuid, 'exit');
  await until('okuma ekranda', async () => (await feed.read()).rows.some((r) => r.name === person.full_name));
  const row = (await feed.read()).rows.find((r) => r.name === person.full_name)!;
  assert.equal(row.type, 'entry');
  assert.equal(row.minutesAgo, 0);
});

test('ekran açık değilken BKDS ekran için yoklanmaz', async (t) => {
  const { bkds, polling, state } = await setup(t);
  state.active = false;
  polling.start();
  await until('ilk yoklama', () => polling.getStats().totalPolls > 0);
  bkds.addActivity(bkds.addPerson().uuid, 'entry');
  const polls = polling.getStats().totalPolls;
  await until('birkaç yoklama daha', () => polling.getStats().totalPolls > polls + 3);
  assert.equal(state.snapshots, 0);
});

test('sürekli istense de liste her istekte yeniden kurulmaz', async (t) => {
  const { polling, feed, state } = await setup(t);
  polling.start();
  await until('bilgi geldi', async () => (await feed.read()).ok);
  const before = state.snapshots;
  for (let i = 0; i < 20; i++) await feed.read();
  assert.equal(state.snapshots, before);
});

test('BKDS kesilince eski liste gösterilmez, dönünce geri gelir', async (t) => {
  const { bkds, polling, feed } = await setup(t);
  bkds.addActivity(bkds.addPerson().uuid, 'entry');
  polling.start();
  await until('liste geldi', async () => (await feed.read()).rows.length > 0);
  bkds.mode = 'down';
  await until('kesinti', async () => !(await feed.read()).ok);
  assert.deepEqual((await feed.read()).rows, []);
  bkds.mode = 'up';
  await until('geri geldi', async () => (await feed.read()).rows.length > 0);
});

test('son başarılı okuma eskidiyse kesinti beklenmeden bilgi yok denir', async (t) => {
  const { polling, feed } = await setup(t);
  polling.start();
  await until('bilgi geldi', async () => (await feed.read()).ok);
  polling.stop();
  assert.equal((await feed.read(Date.now() + 50_000)).ok, true);
  assert.equal((await feed.read(Date.now() + 70_000)).ok, false);
});
