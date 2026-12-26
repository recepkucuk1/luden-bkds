/**
 * LAN auth — pair-code servisi.
 *
 * Sorun: Backend 0.0.0.0:8787'de açık, kurum WiFi'sindeki herkes erişebilir.
 *        Setup endpoint'leri ile BRY creds bile overwrite edilebilir.
 *
 * Çözüm: İki kademeli güven modeli.
 *
 *   1. Localhost (Tauri webview, Mac'in kendisi) → her zaman güvenilir, auth gerekmez.
 *   2. LAN (telefonlar) → device token gerekli.
 *
 * Pairing akışı:
 *   1. Kullanıcı Mac'te bir 6 haneli pair code görür (10 dk geçerli, otomatik döner).
 *   2. Telefon /pair sayfasında kodu girer.
 *   3. Backend kodu doğrular, telefon için kalıcı token üretir.
 *   4. Telefon bundan sonra her isteğe Authorization: Bearer <token> ekler.
 *
 * Pair-code disk'te değil bellekte tutulur (kısa ömürlü). Token'lar persistent.
 */

import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { PairCode } from './pairCode.js';

interface DeviceToken {
  token: string;
  createdAt: string;
  lastSeen: string;
}

interface DevicesFile {
  tokens: DeviceToken[];
}

export class AuthService {
  private code = new PairCode();
  private tokens = new Set<string>();

  constructor(private storagePath: string) {}

  async load(): Promise<void> {
    if (!existsSync(this.storagePath)) return;
    try {
      const data = await readFile(this.storagePath, 'utf-8');
      const parsed = JSON.parse(data) as DevicesFile;
      for (const t of parsed.tokens ?? []) this.tokens.add(t.token);
    } catch {
      // Bozuk dosya — sıfırdan başla
    }
  }

  /** Aktif kod; süresi dolduysa yenisini üretir. */
  getCurrentPairCode(): string {
    return this.code.current();
  }

  getPairCodeExpiry(): number {
    return this.code.expiresAt();
  }

  /**
   * Mac admin manuel "Kodu yenile" tıklayınca çağrılır.
   */
  forceRotateCode(): string {
    return this.code.rotate();
  }

  /** Kodu doğrula. Geçerliyse yeni token üret ve dön. */
  verifyCodeAndIssueToken(code: string): string | null {
    if (!this.code.verify(code)) return null;
    const token = randomUUID();
    this.tokens.add(token);
    void this.persist();
    return token;
  }

  isValidToken(token: string | undefined | null): boolean {
    if (!token) return false;
    return this.tokens.has(token);
  }

  async revokeToken(token: string): Promise<void> {
    this.tokens.delete(token);
    await this.persist();
  }

  async revokeAll(): Promise<void> {
    this.tokens.clear();
    await this.persist();
  }

  tokenCount(): number {
    return this.tokens.size;
  }

  private async persist(): Promise<void> {
    await mkdir(dirname(this.storagePath), { recursive: true });
    const now = new Date().toISOString();
    const data: DevicesFile = {
      tokens: Array.from(this.tokens).map((t) => ({
        token: t,
        createdAt: now,
        lastSeen: now,
      })),
    };
    await writeFile(this.storagePath, JSON.stringify(data, null, 2), 'utf-8');
  }
}
