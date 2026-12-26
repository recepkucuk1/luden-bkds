/**
 * 6 haneli eşleme kodu. Bilgisayarın ekranında gösterilir, eşlenecek cihaza yazılır.
 *
 * Telefon ve veli ekranı ayrı birer PairCode kullanır: televizyona herkesin önünde
 * girilen kodla telefon eşlenememeli.
 *
 *  - Yalnız bellekte durur, 10 dakika geçerlidir.
 *  - Doğru girilince DEĞİŞMEZ: aynı kodla arka arkaya birkaç cihaz eşlenebilir.
 *  - Yanlışta hemen değişmez (yazım hatasına tolerans), 5 yanlıştan sonra ölür.
 *    Yenisi ancak bilgisayarda yeniden gösterilince üretilir; yoksa ağdaki bir
 *    program durmadan tahmin deneyebilirdi.
 */
import { randomInt } from 'node:crypto';

const TTL_MS = 10 * 60 * 1000;
const MAX_WRONG_ATTEMPTS = 5;

export class PairCode {
  private code: string | null = null;
  private expires = 0;
  private wrongAttempts = 0;

  /** Geçerli kod; yoksa ya da süresi dolduysa yenisi üretilir. */
  current(): string {
    return this.isLive() ? this.code! : this.rotate();
  }

  expiresAt(): number {
    return this.expires;
  }

  rotate(): string {
    this.code = String(randomInt(1_000_000)).padStart(6, '0');
    this.expires = Date.now() + TTL_MS;
    this.wrongAttempts = 0;
    return this.code;
  }

  verify(input: string): boolean {
    if (!this.isLive()) return false;
    if (input.trim() === this.code) {
      this.wrongAttempts = 0;
      return true;
    }
    if (++this.wrongAttempts >= MAX_WRONG_ATTEMPTS) {
      this.code = null;
      this.expires = 0;
    }
    return false;
  }

  private isLive(): boolean {
    return this.code !== null && Date.now() <= this.expires;
  }
}
