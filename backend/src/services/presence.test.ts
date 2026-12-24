import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InnovaBryAdapter } from '../adapters/innova.js';
import { CacheService } from './cache.js';
import { PresenceService } from './presence.js';
import { startFakeBkds } from '../test-support/fake-bkds.js';

async function setup(people: number) {
  const bkds = await startFakeBkds({ people });
  const adapter = new InnovaBryAdapter({ baseUrl: bkds.url, username: 'u', password: 'p' });
  return { bkds, presence: new PresenceService(adapter, new CacheService(adapter)) };
}
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });

// 130 kişi: 13'ü personel, 117'si öğrenci (sahte sunucu her 10. kişiyi personel yapar)
test('130 kişilik günde hiçbir ekran kimseyi düşürmez', async (t) => {
  const { bkds, presence } = await setup(130);
  t.after(() => bkds.close());

  await t.test('anlık liste', async () => {
    const snap = await presence.getSnapshot();
    assert.equal(snap.todayCount, 130);
    assert.equal(snap.presence.length, 130);
  });
  await t.test('aylık rapor', async () => {
    assert.equal((await presence.getMonthlyReport(today().slice(0, 7))).length, 130);
  });
  await t.test('takvim', async () => {
    const { days } = await presence.getCalendarMonth(today().slice(0, 7));
    assert.equal(days.find((d) => d.isToday)!.students, 117);
  });
  await t.test('haftalık karşılaştırma', async () => {
    assert.equal((await presence.getWeeklyComparison()).thisWeek.totalIndividuals, 130);
  });
  await t.test('bireyler listesi ve son görülme', async () => {
    const cat = await presence.getAllIndividuals({ lookBackDays: 1 });
    assert.equal(cat.individuals.length, 130);
    assert.equal(cat.individuals.filter((e) => e.lastSeen).length, 130);
  });
  await t.test('manuel eşleşmeler', async () => {
    const first = bkds.individuals[0].uuid; // en erken gelen → son sayfada
    bkds.activities.get(first)![0].is_matched_manually = true;
    const adapter = new InnovaBryAdapter({ baseUrl: bkds.url, username: 'u', password: 'p' });
    const fresh = new PresenceService(adapter, new CacheService(adapter));
    assert.equal((await fresh.getManualMatches()).matches.length, 1);
  });
});
