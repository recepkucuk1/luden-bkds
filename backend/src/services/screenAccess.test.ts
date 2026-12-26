import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ScreenAccess } from './screenAccess.js';

const newPath = async () => join(await mkdtemp(join(tmpdir(), 'brytakip-ekran-')), 'screen.json');
const open = async (path: string) => {
  const access = new ScreenAccess(path);
  await access.load();
  return access;
};

test('veli ekranı kapalı gelir ve kapalıyken kod kabul etmez', async () => {
  const access = await open(await newPath());
  assert.equal(access.isEnabled(), false);
  assert.equal(await access.pair(access.code.current()), null);
});

test('eşlenen ekran uygulama yeniden başlayınca da tanınır', async () => {
  const path = await newPath();
  const access = await open(path);
  await access.enable();
  const token = await access.pair(access.code.current());
  assert.ok(token);
  assert.equal(access.isValidToken(token), true);
  assert.equal(access.isValidToken('uydurma'), false);
  assert.equal(access.isValidToken(undefined), false);

  const again = await open(path);
  assert.equal(again.isEnabled(), true);
  assert.equal(again.isValidToken(token), true);
});

test('kapatınca izinler ölür, yeniden açınca geri gelmez', async () => {
  const path = await newPath();
  const access = await open(path);
  await access.enable();
  const code = access.code.current();
  const token = (await access.pair(code))!;
  await access.disable();
  assert.equal(access.isValidToken(token), false);

  await access.enable();
  assert.equal(access.isValidToken(token), false);
  assert.equal(await access.pair(code), null, 'eski kod da geçmemeli');
  assert.equal((await open(path)).isValidToken(token), false);
});

test('bozuk dosyada ekran kapalı sayılır', async () => {
  for (const content of ['{ yarım', 'null', '[]', '{"enabled":"evet","tokens":"x"}']) {
    const path = await newPath();
    await writeFile(path, content);
    assert.equal((await open(path)).isEnabled(), false, content);
  }
});

test('30 saniyedir liste istemeyen ekran açık sayılmaz', async () => {
  const access = await open(await newPath());
  access.seen('a', 0);
  access.seen('b', 20_000);
  access.seen('b', 25_000);
  assert.equal(access.activeCount(25_000), 2);
  assert.equal(access.activeCount(31_000), 1);
  assert.equal(access.activeCount(60_000), 0);
});
