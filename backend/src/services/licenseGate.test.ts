import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LicenseGate } from './licenseGate.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const T0 = Date.parse('2026-12-26T09:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();

/** Saati elle ilerletilen kapı; `reopen` uygulama yeniden başlamış gibi dosyadan okur. */
async function setup(t: TestContext, file?: string) {
  const dir = await mkdtemp(join(tmpdir(), 'brytakip-lisans-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'license.json');
  if (file !== undefined) await writeFile(path, file);
  const clock = { now: T0 };
  const open = async () => {
    const gate = new LicenseGate(path, () => clock.now);
    await gate.load();
    return gate;
  };
  return { gate: await open(), reopen: open, clock, path };
}

const valid = (paidUntil: string | null) => ({ result: 'valid', paidUntil }) as const;
const refused = { result: 'refused', revoked: false } as const;
const revoked = { result: 'refused', revoked: true } as const;
const unreachable = { result: 'unreachable' } as const;

test('hiç bildirim gelmemişse telefonlar açık', async (t) => {
  const { gate, clock } = await setup(t);
  assert.equal(gate.isBlocked(), false);
  clock.now += 365 * DAY;
  assert.equal(gate.isBlocked(), false);
  assert.equal(gate.phonesCloseAt(), null);
  assert.equal(gate.phoneMessage(), null);
});

test('geçerli abonelikte açık', async (t) => {
  const { gate } = await setup(t);
  await gate.report(valid(iso(T0 + 20 * DAY)));
  assert.equal(gate.isBlocked(), false);
});

test('geçersiz cevap 3 gün sürerse kapanır, daha önce kapanmaz', async (t) => {
  const { gate, clock } = await setup(t);
  await gate.report(refused);
  assert.equal(gate.isBlocked(), false);
  assert.equal(gate.phonesCloseAt(), iso(T0 + 3 * DAY));

  clock.now = T0 + 3 * DAY - 1;
  await gate.report(refused);
  assert.equal(gate.isBlocked(), false);

  clock.now = T0 + 3 * DAY;
  await gate.report(refused);
  assert.equal(gate.isBlocked(), true);
  assert.match(gate.phoneMessage()!, /aboneliği aktif değil/);
});

test('yalnız zaman geçti diye kapanmaz: süre dolduktan sonra bir kontrol gerekir', async (t) => {
  const { gate, clock } = await setup(t);
  await gate.report(refused);
  clock.now = T0 + 30 * DAY; // pencere bu süre boyunca hiç kontrol yapamadı
  assert.equal(gate.isBlocked(), false);
  await gate.report(refused);
  assert.equal(gate.isBlocked(), true);
});

test('yenileme gecikmesi: 3 gün dolmadan geçerli olursa süre baştan başlar', async (t) => {
  const { gate, clock } = await setup(t);
  await gate.report(refused);
  clock.now += 1 * DAY;
  await gate.report(valid(iso(clock.now + 30 * DAY)));
  clock.now += 30 * DAY;
  await gate.report(refused);
  assert.equal(gate.isBlocked(), false);
  assert.equal(gate.phonesCloseAt(), iso(clock.now + 3 * DAY));
});

test('kapandıktan sonra ödeme yapılınca hemen açılır', async (t) => {
  const { gate, clock } = await setup(t);
  await gate.report(refused);
  clock.now += 4 * DAY;
  await gate.report(refused);
  assert.equal(gate.isBlocked(), true);
  await gate.report(valid(iso(clock.now + 30 * DAY)));
  assert.equal(gate.isBlocked(), false);
  assert.equal(gate.phoneMessage(), null);
});

test('yönetim panelinden iptal edilen lisansta beklemeden kapanır', async (t) => {
  const { gate } = await setup(t);
  await gate.report(revoked);
  assert.equal(gate.isBlocked(), true);
});

test('internet yokken ödenmiş son günden 3 gün sonrasına kadar açık', async (t) => {
  const { gate, clock } = await setup(t);
  const paidUntil = T0 + 20 * DAY;
  await gate.report(valid(iso(paidUntil)));

  clock.now = paidUntil + 3 * DAY - 1;
  await gate.report(unreachable);
  assert.equal(gate.isBlocked(), false);

  clock.now = paidUntil + 3 * DAY;
  await gate.report(unreachable);
  assert.equal(gate.isBlocked(), true);
  assert.match(gate.phoneMessage()!, /doğrulanamadı/);
});

test('ödenmiş gün bilinmiyorsa ya da geçmişse internet için en az 24 saat tanınır', async (t) => {
  for (const paidUntil of [null, iso(T0 - 5 * DAY), 'bozuk tarih']) {
    const { gate } = await setup(t);
    await gate.report(valid(paidUntil));
    assert.equal(gate.phonesCloseAt(), iso(T0 + 1 * DAY + 3 * DAY), `paidUntil=${paidUntil}`);
  }
});

test('hiç geçerli cevap alınmadan internet yoksa açık kalır', async (t) => {
  const { gate, clock } = await setup(t);
  await gate.report(unreachable);
  clock.now += 60 * DAY;
  await gate.report(unreachable);
  assert.equal(gate.isBlocked(), false);
});

test('geçersiz cevaptan sonra interneti kesmek süreyi uzatmaz', async (t) => {
  const { gate, clock } = await setup(t);
  await gate.report(valid(iso(T0 + 20 * DAY)));
  await gate.report(refused);
  clock.now += 3 * DAY;
  await gate.report(unreachable);
  assert.equal(gate.isBlocked(), true);
  assert.match(gate.phoneMessage()!, /aboneliği aktif değil/);
});

test('uygulama yeniden başlayınca süre ve engel korunur', async (t) => {
  const { gate, clock, reopen } = await setup(t);
  await gate.report(refused);
  clock.now += 2 * DAY;
  const second = await reopen();
  assert.equal(second.phonesCloseAt(), iso(T0 + 3 * DAY));
  clock.now += 1 * DAY;
  await second.report(refused);
  assert.equal((await reopen()).isBlocked(), true);
});

test('bozuk dosya telefonları kapatmaz', async (t) => {
  for (const file of ['{yarım', 'null', '[]', '{"refusedSince":5,"lastCheckAt":{}}', '{"refusedSince":"dün","lastCheckAt":"bugün"}']) {
    const { gate } = await setup(t, file);
    assert.equal(gate.isBlocked(), false, file);
    assert.equal(gate.phoneMessage(), null, file);
    assert.equal(gate.phonesCloseAt(), null, file);
  }
});

test('dosyaya yazılamazsa karar bellekte yine doğru', async (t) => {
  const { path } = await setup(t);
  const gate = new LicenseGate(join(path, 'klasor-degil', 'license.json'), () => T0);
  await writeFile(path, 'dosya');
  await gate.report(revoked);
  assert.equal(gate.isBlocked(), true);
});

test('dosyada lisans anahtarı ya da kurum bilgisi durmaz', async (t) => {
  const { gate, path } = await setup(t);
  await gate.report(valid(iso(T0 + DAY)));
  assert.deepEqual(Object.keys(JSON.parse(await readFile(path, 'utf-8'))).sort(), [
    'lastCheckAt', 'lastOkAt', 'paidUntil', 'refusedSince', 'revoked',
  ]);
});
