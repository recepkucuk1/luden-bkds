import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InnovaBryAdapter } from './innova.js';
import { startFakeBkds } from '../test-support/fake-bkds.js';

const connect = (url: string, opts?: { requestTimeoutMs?: number }) =>
  new InnovaBryAdapter({ baseUrl: url, username: 'u', password: 'p' }, opts);

test('günlük özet 100 kişiyi aşınca hepsini getirir', async (t) => {
  const bkds = await startFakeBkds({ people: 230 });
  t.after(() => bkds.close());
  const res = await connect(bkds.url).getFullActivitySummary();
  assert.equal(res.count, 230);
  assert.equal(new Set(res.results.map((r) => r.individual_uuid)).size, 230);
});

test('kayıtlı birey listesi tek sayfayı aşınca hepsini getirir', async (t) => {
  const bkds = await startFakeBkds({ people: 230 });
  t.after(() => bkds.close());
  const all = await connect(bkds.url).listAllIndividuals();
  assert.equal(all.length, 230);
});

test('sayfalar okunurken yeni biri girerse kimse iki kez sayılmaz', async (t) => {
  const bkds = await startFakeBkds({ people: 150 });
  t.after(() => bkds.close());
  // Yeni giriş listenin başına eklenir → 1. sayfanın sonuncusu 2. sayfaya kayar
  bkds.afterSummaryRequest = () => {
    bkds.afterSummaryRequest = null;
    bkds.addActivity(bkds.addPerson().uuid, 'entry');
  };
  const { results } = await connect(bkds.url).getFullActivitySummary();
  const uuids = results.map((r) => r.individual_uuid);
  assert.equal(uuids.length, new Set(uuids).size, 'yinelenen kişi var');
  assert.equal(uuids.length, 150);
});

test('sunucu sayfa numarasını yok sayarsa sonsuz döngüye girmez', async (t) => {
  const bkds = await startFakeBkds({ people: 150 });
  t.after(() => bkds.close());
  bkds.ignorePage = true;
  const { results } = await connect(bkds.url).getFullActivitySummary();
  assert.equal(results.length, 100);
});

test('cevap vermeyen sunucu süresiz bekletmez', async (t) => {
  const bkds = await startFakeBkds({ people: 1 });
  t.after(() => bkds.close());
  bkds.mode = 'hang';
  const outcome = await Promise.race([
    connect(bkds.url, { requestTimeoutMs: 50 }).getFullActivitySummary().then(() => 'cevap', () => 'hata'),
    new Promise((r) => setTimeout(r, 1500, 'hâlâ bekliyor')),
  ]);
  assert.equal(outcome, 'hata');
});

test('kurulum denemesi Mac engelini sunucu hatasından ayırır', async () => {
  const dead = { baseUrl: 'http://127.0.0.1:1', username: 'u', password: 'p' };
  const blocked = await new InnovaBryAdapter(dead, { isMacNetworkBlock: () => true }).testCredentials(dead);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.macBlocked, true);
  assert.match(blocked.error!, /Mac/);

  const down = await new InnovaBryAdapter(dead, { isMacNetworkBlock: () => false }).testCredentials(dead);
  assert.ok(!down.macBlocked);
  assert.match(down.error!, /Sunucuya ulaşılamadı/);
});
