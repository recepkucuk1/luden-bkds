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

// Kamera yönü sık karıştırır: ilk okuma "çıkış", son okuma "giriş" yazılabilir.
// Kural (PROJECT_CONTEXT): yöne bakılmaz, ilk okuma → son okuma.
test('süre ve ders, okumanın yönüne bakılmadan ilk ve son okumadan hesaplanır', async (t) => {
  const { bkds, presence } = await setup(0);
  t.after(() => bkds.close());
  const day = new Date(Date.now() - 24 * 3600 * 1000)
    .toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
  const at = (hms: string) => `${day}T${hms}+03:00`;
  const person = (...reads: Array<['entry' | 'exit', string]>) => {
    const { uuid } = bkds.addPerson();
    for (const [type, hms] of reads) bkds.addActivity(uuid, type, at(hms));
    return uuid;
  };

  const misread = person(
    ['exit', '10:59:28'], ['entry', '11:42:16'], ['exit', '11:51:52'],
    ['exit', '12:36:20'], ['entry', '12:36:30'],
  );
  const single = person(['exit', '09:00:00']);

  await t.test('kart: 10:59 → 12:36, tek okumada son saat boş', async () => {
    const { presence: list } = await presence.getSnapshot({ date: day });
    const card = (uuid: string) => {
      const p = list.find((x) => x.individual.uuid === uuid)!;
      return [p.firstEntry, p.lastExit];
    };
    assert.deepEqual(card(misread), [at('10:59:28'), at('12:36:30')]);
    assert.deepEqual(card(single), [at('09:00:00'), null]);
  });
  await t.test('kişinin ay görünümü', async () => {
    const { days } = await presence.getIndividualMonth(misread, day.slice(0, 7));
    assert.deepEqual(days, [{
      date: day, lessons: 2, durationMinutes: 97,
      firstEntry: at('10:59:28'), lastExit: at('12:36:30'),
    }]);
  });
  await t.test('takvim', async () => {
    const { days } = await presence.getCalendarMonth(day.slice(0, 7));
    assert.equal(days.find((d) => d.date === day)!.lessons, 2);
  });
  await t.test('aylık rapor', async () => {
    const rows = await presence.getMonthlyReport(day.slice(0, 7));
    const row = rows.find((r) => r.uuid === misread)!;
    assert.deepEqual([row.durationMinutes, row.lessons], [97, 2]);
    assert.equal(rows.find((r) => r.uuid === single)!.lastExit, null);
  });
});
