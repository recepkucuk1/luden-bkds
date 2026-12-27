import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { InnovaBryAdapter } from '../adapters/innova.js';
import { CacheService } from './cache.js';
import { PollingService, pollDelay, retryDelay, type BryStatus, type NewActivityEvent } from './polling.js';
import { startFakeBkds } from '../test-support/fake-bkds.js';

async function setup(t: TestContext, people: number, intervalMs = 20) {
  const bkds = await startFakeBkds({ people });
  const adapter = new InnovaBryAdapter({ baseUrl: bkds.url, username: 'u', password: 'p' });
  // Mesai dışı aralığı da kısa: test gece de pazar günü de aynı sürede bitsin
  const polling = new PollingService(adapter, new CacheService(adapter), intervalMs, intervalMs);
  polling.on('error', () => {});
  t.after(async () => {
    polling.stop();
    await bkds.close();
  });
  return { bkds, polling };
}
// events.once kullanılmıyor: 'error' olayı gelince başka olayı bekleyeni de reddeder
const next = <T>(p: PollingService, event: string) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${event} gelmedi`)), 5000);
    p.once(event, (v: T) => {
      clearTimeout(timer);
      resolve(v);
    });
  });

test('130 kişilik günde ilk gelenin çıkışı da bildirilir', async (t) => {
  const { bkds, polling } = await setup(t, 130);
  polling.start();
  await next(polling, 'snapshotReady');
  const firstArrival = bkds.individuals[0].uuid; // ilk sayfaya sığmayan kişi
  const event = next<NewActivityEvent>(polling, 'newActivity');
  bkds.addActivity(firstArrival, 'exit');
  assert.equal((await event).activity.individual_uuid, firstArrival);
});

test('BKDS düşünce ve dönünce durum değişikliği bildirilir', async (t) => {
  const { bkds, polling } = await setup(t, 3);
  polling.start();
  await next(polling, 'snapshotReady');
  assert.equal(polling.getBryStatus().online, true);

  const down = next<BryStatus>(polling, 'statusChange');
  bkds.mode = 'down';
  const offline = await down;
  assert.equal(offline.online, false);
  assert.ok(offline.lastSuccessAt, 'son başarılı okuma zamanı taşınmalı');

  const up = next<BryStatus>(polling, 'statusChange');
  bkds.mode = 'up';
  assert.equal((await up).online, true);
});

test('tek seferlik hata kesinti sayılmaz', async (t) => {
  const { bkds, polling } = await setup(t, 3);
  polling.start();
  await next(polling, 'snapshotReady');
  const changes: BryStatus[] = [];
  polling.on('statusChange', (s) => changes.push(s));

  const failed = next(polling, 'error');
  bkds.mode = 'down';
  await failed;
  bkds.mode = 'up';
  const after = next(polling, 'newActivity');
  bkds.addActivity(bkds.individuals[0].uuid, 'exit');
  await after;
  assert.deepEqual(changes, []);
});

test('kesintide retryNow uzun beklemeyi atlar', async (t) => {
  // 400ms aralık → 2 hatadan sonra sıradaki deneme 1600ms sonra
  const { bkds, polling } = await setup(t, 3, 400);
  bkds.mode = 'down';
  polling.start();
  await next(polling, 'statusChange');
  bkds.mode = 'up';
  const up = next<BryStatus>(polling, 'statusChange');
  const startedAt = Date.now();
  polling.retryNow();
  assert.equal((await up).online, true);
  assert.ok(Date.now() - startedAt < 1000, 'bekleme atlanmadı');
});

test('pazar gündüz yalnız veli ekranı açıkken sık yoklanır, gece hiçbir zaman', () => {
  const delay = (iso: string, screenActive: boolean) => pollDelay(new Date(iso), screenActive, 5, 60);
  const [friday, sunday] = ['2026-12-25', '2026-12-27'];
  for (const active of [false, true]) {
    assert.equal(delay(`${friday}T14:00:00+03:00`, active), 5);
    assert.equal(delay(`${friday}T23:00:00+03:00`, active), 60);
    assert.equal(delay(`${sunday}T06:59:00+03:00`, active), 60);
    assert.equal(delay(`${sunday}T22:00:00+03:00`, active), 60);
  }
  assert.equal(delay(`${sunday}T14:00:00+03:00`, false), 60);
  assert.equal(delay(`${sunday}T14:00:00+03:00`, true), 5);
});

test('kesintide denemeler seyrekleşir; veli ekranı açıkken en çok yarım dakika beklenir', () => {
  const delays = (screenActive: boolean) => [1, 2, 3, 4, 20].map((errors) => retryDelay(errors, screenActive, 5_000));
  assert.deepEqual(delays(false), [10_000, 20_000, 40_000, 80_000, 300_000]);
  assert.deepEqual(delays(true), [10_000, 20_000, 30_000, 30_000, 30_000]);
});

for (const [name, now, hurries] of [
  ['pazar gündüz veli ekranı açılınca dakikalık bekleme yarıda kesilir', '2026-12-27T14:00:00+03:00', true],
  ['gece veli ekranı açılınca bekleme kesilmez', '2026-12-27T23:00:00+03:00', false],
] as const) {
  test(name, async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse(now) });
    const bkds = await startFakeBkds({ people: 2 });
    const adapter = new InnovaBryAdapter({ baseUrl: bkds.url, username: 'u', password: 'p' });
    const polling = new PollingService(adapter, new CacheService(adapter), 20, 60_000);
    polling.on('error', () => {}); // test biterken yarıda kalan yoklama süreci düşürmesin
    t.after(async () => {
      polling.stop();
      await bkds.close();
    });
    let active = false;
    polling.setScreenActive(() => active);
    const pollsAfterHurry = async () => {
      polling.hurry();
      await new Promise((r) => setTimeout(r, 250));
      return polling.getStats().totalPolls;
    };

    polling.start();
    await next(polling, 'snapshotReady');
    assert.equal(await pollsAfterHurry(), 1, 'ekran kapalıyken acele etmez');
    active = true;
    const polls = await pollsAfterHurry();
    assert.ok(hurries ? polls > 3 : polls === 1, `${polls} yoklama`);
  });
}

/** Her yoklaması verilen koda göre düşen polling; 'BLOCK' Mac engelini temsil eder. */
function failingPolling(t: TestContext, codes: string[]) {
  let turn = 0;
  const adapter = {
    getFullActivitySummary: async () => {
      const code = codes[Math.min(turn++, codes.length - 1)];
      if (code === 'OK') return { count: 0, results: [] };
      throw new Error(code);
    },
  } as unknown as InnovaBryAdapter;
  const polling = new PollingService(
    adapter, new CacheService(adapter), 1, 1, (err) => (err as Error).message === 'BLOCK',
  );
  polling.on('error', () => {});
  t.after(() => polling.stop());
  return polling;
}
const afterPolls = async (polling: PollingService, count: number) => {
  polling.start();
  while (polling.getStats().totalPolls < count) await new Promise((r) => setTimeout(r, 1));
  polling.stop();
  return polling.getBryStatus();
};

test('üst üste Mac engeli durumla birlikte bildirilir', async (t) => {
  const status = await afterPolls(failingPolling(t, ['BLOCK']), 2);
  assert.equal(status.online, false);
  assert.equal(status.macBlocked, true);
});

test('kapalı sunucunun arasına karışan tek engel hatası Mac engeli sayılmaz', async (t) => {
  assert.equal((await afterPolls(failingPolling(t, ['DOWN', 'BLOCK']), 2)).macBlocked, false);
  assert.equal((await afterPolls(failingPolling(t, ['BLOCK', 'BLOCK', 'DOWN']), 3)).macBlocked, false);
});

test('bağlantı gelince Mac engeli uyarısı kalkar', async (t) => {
  const status = await afterPolls(failingPolling(t, ['BLOCK', 'BLOCK', 'OK']), 3);
  assert.deepEqual([status.online, status.macBlocked], [true, false]);
});
