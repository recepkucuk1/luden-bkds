/**
 * macOS "Yerel Ağ" izni uygulamaya işlemiyorsa bağlantı daha ağa çıkmadan
 * EHOSTUNREACH ile düşer; kapalı sunucu ise zaman aşımı ya da EHOSTDOWN verir.
 * Her güncellemeden sonra olabilir, izin listede açık görünse bile.
 */

import { BlockList } from 'node:net';
import { networkInterfaces } from 'node:os';

export function isMacNetworkBlock(
  err: unknown,
  { platform = process.platform, interfaces = networkInterfaces() } = {},
): boolean {
  if (platform !== 'darwin') return false;
  const cause = (err as { cause?: { code?: string; address?: string } } | null | undefined)?.cause;
  if (cause?.code !== 'EHOSTUNREACH' || !cause.address) return false;

  // WiFi kapalıyken de aynı hata gelir. Sunucu Mac'in kendi ağındaysa yol vardır,
  // geriye engel kalır.
  const ownNetworks = new BlockList();
  for (const net of Object.values(interfaces).flat()) {
    if (!net || net.internal || net.family !== 'IPv4' || !net.cidr) continue;
    const [address, prefix] = net.cidr.split('/');
    ownNetworks.addSubnet(address, Number(prefix));
  }
  return ownNetworks.check(cause.address);
}
