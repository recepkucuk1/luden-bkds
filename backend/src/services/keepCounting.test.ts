import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { KeepCounting } from './keepCounting.js';

const NOW = Date.parse('2026-12-23T10:00:00+03:00');
const at = (hms: string, day = '2026-12-23') => `${day}T${hms}+03:00`;

async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'brytakip-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'keep-counting.json');
  return { path, keep: new KeepCounting(path, () => NOW) };
}

test('sürdürülen okumadan sonra okuma gelmedikçe sayım sürer', async (t) => {
  const { keep } = await setup(t);
  assert.equal(keep.isActive('ali', at('09:00:03')), false);

  await keep.start('ali', at('09:00:03'));
  assert.equal(keep.isActive('ali', at('09:00:03')), true);
  assert.equal(keep.isActive('ali', '2026-12-23T06:00:03.000Z'), true, 'aynı an, başka yazım');
  assert.equal(keep.isActive('ayşe', at('09:00:03')), false, 'başkasını etkilemez');
  assert.equal(keep.isActive('ali', at('09:50:00')), false, 'yeni okuma bitirir');
});

test('durdurunca sayım biter', async (t) => {
  const { keep } = await setup(t);
  await keep.start('ali', at('09:00:03'));
  await keep.stop('ali');
  assert.equal(keep.isActive('ali', at('09:00:03')), false);
});

test('uygulama yeniden açılınca sayım kaldığı yerden sürer', async (t) => {
  const { keep, path } = await setup(t);
  await keep.start('ali', at('09:00:03'));
  const reopened = new KeepCounting(path, () => NOW);
  await reopened.load();
  assert.equal(reopened.isActive('ali', at('09:00:03')), true);
});

test('önceki günlerin kaydı dosyada birikmez', async (t) => {
  const { path } = await setup(t);
  await writeFile(path, JSON.stringify({ eski: at('09:00:00', '2026-12-22') }));
  const keep = new KeepCounting(path, () => NOW);
  await keep.load();
  await keep.start('ali', at('09:00:03'));
  assert.deepEqual(JSON.parse(await readFile(path, 'utf-8')), { ali: at('09:00:03') });
});

test('dosya yoksa ya da bozuksa kimsenin sayımı sürdürülmez', async (t) => {
  const { keep, path } = await setup(t);
  await keep.load();
  assert.equal(keep.isActive('ali', at('09:00:03')), false);
  for (const broken of ['{yarım', 'null', '[]', '{"ali":5}', '{"ali":"dün"}']) {
    await writeFile(path, broken);
    const reopened = new KeepCounting(path, () => NOW);
    await reopened.load();
    assert.equal(reopened.isActive('ali', at('09:00:03')), false, broken);
  }
});
