/**
 * Veli ekranı (girişteki televizyon): açık mı, hangi cihazlar görebilir?
 *
 * Ekran izni telefon izninden (AuthService) bilerek ayrıdır: televizyon yalnız
 * `/api/screen` listesini alır; fotoğraf, kişi ayrıntısı ve raporlara ulaşamaz.
 *
 * Ekran KAPALI gelir, kurum açar (LEGAL_AND_KVKK.md §7). Dosya yoksa ya da
 * bozuksa da kapalı sayılır.
 */
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { PairCode } from './pairCode.js';

/** Bu süredir liste istemeyen ekran kapalı sayılır (sayfa 2 sn'de bir ister). */
const ACTIVE_MS = 30_000;

interface ScreenFile {
  enabled: boolean;
  enabledAt: string | null;
  tokens: string[];
}

export class ScreenAccess {
  readonly code = new PairCode();
  private enabledAt: string | null = null;
  private tokens = new Set<string>();
  private lastSeen = new Map<string, number>();

  constructor(private storagePath: string) {}

  async load(): Promise<void> {
    try {
      const file = JSON.parse(await readFile(this.storagePath, 'utf-8')) as ScreenFile;
      if (file.enabled !== true || !Array.isArray(file.tokens)) return;
      this.enabledAt = file.enabledAt ?? new Date().toISOString();
      this.tokens = new Set(file.tokens);
    } catch {
      // Dosya yok ya da bozuk: kapalı kalır
    }
  }

  isEnabled(): boolean {
    return this.enabledAt !== null;
  }

  async enable(): Promise<void> {
    if (this.isEnabled()) return;
    this.enabledAt = new Date().toISOString();
    await this.persist();
  }

  /** Kapatır; eşlenmiş bütün ekranların izni silinir, gösterilen kod da düşer. */
  async disable(): Promise<void> {
    this.enabledAt = null;
    this.tokens.clear();
    this.lastSeen.clear();
    this.code.rotate();
    await this.persist();
  }

  /** Kod doğruysa ekranın kalıcı iznini döner. */
  async pair(code: string): Promise<string | null> {
    if (!this.isEnabled() || !this.code.verify(code)) return null;
    const token = randomUUID();
    this.tokens.add(token);
    await this.persist();
    return token;
  }

  isValidToken(token: string | undefined): boolean {
    return this.isEnabled() && token !== undefined && this.tokens.has(token);
  }

  /** Ekran liste istedi. `client`: izni ya da bilgisayarın kendisi için sabit bir ad. */
  seen(client: string, now = Date.now()): void {
    this.lastSeen.set(client, now);
  }

  /** Şu an açık duran ekran sayısı. */
  activeCount(now = Date.now()): number {
    for (const [client, at] of this.lastSeen) {
      if (now - at > ACTIVE_MS) this.lastSeen.delete(client);
    }
    return this.lastSeen.size;
  }

  private async persist(): Promise<void> {
    const file: ScreenFile = {
      enabled: this.isEnabled(),
      enabledAt: this.enabledAt,
      tokens: [...this.tokens],
    };
    await mkdir(dirname(this.storagePath), { recursive: true });
    await writeFile(this.storagePath, JSON.stringify(file, null, 2), 'utf-8');
  }
}
