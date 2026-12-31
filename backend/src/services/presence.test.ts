import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { InnovaBryAdapter } from '../adapters/innova.js';
import { CacheService } from './cache.js';
import { PresenceService } from './presence.js';
import { KeepCounting } from './keepCounting.js';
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

// Ana ekran bugün içeride olanın süresini canlı işletir; aylık ekranlar da aynı sayıyı göstermeli.
test('bugün içeride olanın dersi aylık ekranlarda da şu ana kadar sayılır', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-23T15:00:00+03:00') });
  const { bkds, presence } = await setup(0);
  t.after(() => bkds.close());

  const student = bkds.addPerson().uuid;
  bkds.addActivity(student, 'entry', '2026-12-22T09:00:00+03:00'); // geçmiş gün, tek okuma
  bkds.addActivity(student, 'entry', '2026-12-23T12:30:00+03:00'); // bugün, 150 dk'dır içeride
  const staff = bkds.addPerson();
  staff.individual_type = 2;
  bkds.addActivity(staff.uuid, 'entry', '2026-12-23T08:30:00+03:00');

  await t.test('kişinin ay görünümü', async () => {
    const { days } = await presence.getIndividualMonth(student, '2026-12');
    assert.deepEqual(days.map((d) => [d.date, d.lessons, d.durationMinutes, d.lastExit]), [
      ['2026-12-22', 0, null, null],
      ['2026-12-23', 3, 150, null],
    ]);
  });
  await t.test('takvim', async () => {
    const { days } = await presence.getCalendarMonth('2026-12');
    assert.deepEqual(days.slice(-2).map((d) => [d.date, d.lessons]), [['2026-12-22', 0], ['2026-12-23', 3]]);
  });
  await t.test('aylık rapor', async () => {
    const rows = await presence.getMonthlyReport('2026-12');
    const row = (uuid: string, date: string) => {
      const r = rows.find((x) => x.uuid === uuid && x.date === date)!;
      return [r.durationMinutes, r.lessons, r.lastExit];
    };
    assert.deepEqual(row(student, '2026-12-23'), [150, 3, null]);
    assert.deepEqual(row(student, '2026-12-22'), [null, 0, null]);
    assert.deepEqual(row(staff.uuid, '2026-12-23'), [390, null, null]); // personele ders yok
  });
});

// İki kamera 3 sn arayla okudu, 100 dk önce. Düğmeye basılınca bütün ekranlar aynı şeyi söylemeli.
test('elle sürdürülen sayım yeni okuma gelene kadar bütün ekranlarda işler', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-23T10:40:03+03:00') });
  const { bkds } = await setup(0);
  const dir = await mkdtemp(join(tmpdir(), 'brytakip-test-'));
  const keepCounting = new KeepCounting(join(dir, 'keep-counting.json'));
  t.after(async () => {
    await bkds.close();
    await rm(dir, { recursive: true, force: true });
  });
  const { uuid } = bkds.addPerson();
  const first = '2026-12-23T09:00:00+03:00';
  const doubled = '2026-12-23T09:00:03+03:00';
  bkds.addActivity(uuid, 'entry', first);
  bkds.addActivity(uuid, 'exit', doubled);
  // Dün de çift okunmuş: geçmiş güne etkisi olmamalı
  bkds.addActivity(uuid, 'entry', '2026-12-22T09:00:00+03:00');
  bkds.addActivity(uuid, 'exit', '2026-12-22T09:00:03+03:00');

  // Her seferinde yeni servis: önbellekteki eski cevap sonucu gizlemesin
  const fresh = () => {
    const adapter = new InnovaBryAdapter({ baseUrl: bkds.url, username: 'u', password: 'p' });
    return new PresenceService(adapter, new CacheService(adapter), keepCounting);
  };
  const look = async () => {
    const p = fresh();
    const card = (await p.getSnapshot()).presence[0];
    const today = (await p.getIndividualMonth(uuid, '2026-12')).days.find((d) => d.date === '2026-12-23')!;
    const report = (await p.getMonthlyReport('2026-12')).find((r) => r.date === '2026-12-23')!;
    const calendar = (await p.getCalendarMonth('2026-12')).days.find((d) => d.isToday)!;
    return {
      card: [card.firstEntry, card.lastExit, card.isContinued],
      person: [today.lessons, today.durationMinutes, today.lastExit],
      report: [report.lessons, report.durationMinutes, report.lastExit],
      calendar: calendar.lessons,
    };
  };
  const stopped = {
    card: [first, doubled, false], person: [0, 0, doubled], report: [0, 0, doubled], calendar: 0,
  };

  assert.deepEqual(await look(), stopped, 'basılmadan önce');

  await keepCounting.start(uuid, doubled);
  assert.deepEqual(await look(), {
    card: [first, null, true], person: [2, 100, null], report: [2, 100, null], calendar: 2,
  }, 'basılınca');

  await t.test('geçmiş gün kameranın okumalarında kalır', async () => {
    const card = (await fresh().getSnapshot({ date: '2026-12-22' })).presence[0];
    assert.deepEqual([card.lastExit, card.isContinued], ['2026-12-22T09:00:03+03:00', false]);
  });

  await keepCounting.stop(uuid);
  assert.deepEqual(await look(), stopped, 'durdurunca');

  await keepCounting.start(uuid, doubled);
  bkds.addActivity(uuid, 'exit', '2026-12-23T09:00:01+03:00'); // sonradan eklenen eski okuma
  assert.equal((await look()).card[2], true, 'eski okuma bitirmez');

  const left = '2026-12-23T10:40:00+03:00';
  bkds.addActivity(uuid, 'exit', left);
  assert.deepEqual(await look(), {
    card: [first, left, false], person: [2, 100, left], report: [2, 100, left], calendar: 2,
  }, 'gerçek çıkış okununca');
});

test('kaydı ya da adı alınamayan kişiler sessizce kaybolmaz', async (t) => {
  const bkds = await startFakeBkds({ people: 4 });
  t.after(() => bkds.close());
  const adapter = new InnovaBryAdapter({ baseUrl: bkds.url, username: 'u', password: 'p' });
  const [a, b] = bkds.individuals.map((p) => p.uuid);
  const fail = async () => { throw new Error('bakım'); };
  const { getIndividual, getIndividualActivities } = adapter;
  adapter.getIndividual = (uuid) => (uuid === a ? fail() : getIndividual.call(adapter, uuid));
  adapter.getIndividualActivities = (uuid, opts) =>
    uuid === b ? fail() : getIndividualActivities.call(adapter, uuid, opts);

  const snap = await new PresenceService(adapter, new CacheService(adapter)).getSnapshot();
  assert.deepEqual([...snap.missing].sort(), [a, b].sort());
  assert.equal(snap.presence.length, 2);
});
