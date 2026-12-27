import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { networkInterfaces } from 'node:os';
import { isMacNetworkBlock } from './macNetworkBlock.js';

const ipv4 = (cidr: string, internal = false) =>
  [{ family: 'IPv4', cidr, internal, address: cidr.split('/')[0] }] as any;
const wifi = { lo0: ipv4('127.0.0.1/8', true), en0: ipv4('192.168.1.111/24') } as ReturnType<typeof networkInterfaces>;
const mac = { platform: 'darwin' as NodeJS.Platform, interfaces: wifi };
const fetchError = (code: string, address = '192.168.1.102') =>
  Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(code), { code, address }) });

test('aynı ağdaki sunucuya "yol yok" hatası Mac engelidir', () => {
  assert.equal(isMacNetworkBlock(fetchError('EHOSTUNREACH'), mac), true);
});

test('kapalı sunucu Mac engeli sayılmaz', () => {
  for (const code of ['EHOSTDOWN', 'UND_ERR_CONNECT_TIMEOUT', 'ECONNREFUSED', 'ETIMEDOUT']) {
    assert.equal(isMacNetworkBlock(fetchError(code), mac), false, code);
  }
});

test('WiFi kapalıysa ya da sunucu başka ağdaysa Mac engeli sayılmaz', () => {
  const offline = { ...mac, interfaces: { lo0: wifi.lo0 } };
  assert.equal(isMacNetworkBlock(fetchError('EHOSTUNREACH'), offline), false);
  assert.equal(isMacNetworkBlock(fetchError('EHOSTUNREACH', '10.0.0.5'), mac), false);
});

test("Windows'ta Mac engeli yoktur", () => {
  assert.equal(isMacNetworkBlock(fetchError('EHOSTUNREACH'), { ...mac, platform: 'win32' }), false);
});

test('nedeni belli olmayan hata Mac engeli sayılmaz', () => {
  for (const err of [new Error('INNOVA login failed: 500'), undefined, null, 'x']) {
    assert.equal(isMacNetworkBlock(err, mac), false);
  }
});
