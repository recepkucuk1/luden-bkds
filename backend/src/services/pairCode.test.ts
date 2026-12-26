import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PairCode } from './pairCode.js';

const wrongFor = (code: string) => (code === '000000' ? '111111' : '000000');

test('doğru kod birden çok cihaz için geçer', () => {
  const pair = new PairCode();
  const code = pair.current();
  assert.match(code, /^\d{6}$/);
  assert.equal(pair.verify(code), true);
  assert.equal(pair.verify(` ${code} `), true);
  assert.equal(pair.current(), code);
});

test('kod hiç gösterilmediyse hiçbir şey geçmez', () => {
  assert.equal(new PairCode().verify(''), false);
  assert.equal(new PairCode().verify('000000'), false);
});

test('beş yanlış denemeden sonra eski kod geçmez', () => {
  const pair = new PairCode();
  const code = pair.current();
  for (let i = 0; i < 4; i++) assert.equal(pair.verify(wrongFor(code)), false);
  assert.equal(pair.verify(code), true, 'dört yanlış kodu düşürmemeli');
  for (let i = 0; i < 5; i++) pair.verify(wrongFor(code));
  assert.equal(pair.expiresAt(), 0, 'bilgisayarda yeniden gösterilene kadar geçerli kod olmamalı');
  assert.equal(pair.verify(code), false);
  assert.notEqual(pair.current(), code);
  assert.equal(pair.verify(code), false);
});

test('on dakika sonra kod geçmez, yenisi üretilir', (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const pair = new PairCode();
  const code = pair.current();
  assert.equal(pair.expiresAt(), 10 * 60 * 1000);
  t.mock.timers.tick(10 * 60 * 1000 + 1);
  assert.equal(pair.verify(code), false);
  assert.ok(pair.current() && pair.expiresAt() > 10 * 60 * 1000 + 1);
});
