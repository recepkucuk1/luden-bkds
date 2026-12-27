/**
 * Abonelik geçersizken eşli telefonlar veri alabilir mi?
 *
 * Siteye (brytakip.com) bilgisayardaki pencere sorar ve cevabı buraya bildirir;
 * arka uç internete çıkmaz. Burası sonucu saklar ve yalnız telefonlar için karar
 * verir. Bilgisayar ekranının kendi, daha sıkı kuralı ön yüzdedir (utils/license.ts).
 *
 * Neden hemen kapatmıyoruz: site dönem bittiği anda "geçersiz" der, iyzico yenileme
 * parasını sonra çekebilir. Ödeyen kurumun yanlışlıkla kapanması, engelin geç
 * gelmesinden kötüdür. Aynı sebeple telefonlar yalnız zaman geçti diye kapanmaz:
 * süre dolduktan SONRA yapılmış ve "geçerli" cevabı getirmemiş bir kontrol gerekir.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const HOUR_MS = 60 * 60 * 1000;
/** "Geçersiz" cevabı ya da ödenmiş son günden sonra telefonlara tanınan süre. */
const PHONE_GRACE_MS = 3 * 24 * HOUR_MS;
/** Ödenmiş son gün geride kalmış olsa bile internet kesintisine tanınan en az süre. */
const OFFLINE_MIN_MS = 24 * HOUR_MS;

/** Penceredeki her lisans kontrolünün sonucu. */
export type LicenseReport =
  | { result: 'valid'; paidUntil: string | null }
  | { result: 'refused'; revoked: boolean }
  | { result: 'unreachable' };

/** Diskte duran bilgi. Lisans anahtarı ve kurum bilgisi bilerek yok. */
interface LicenseState {
  /** Geçerli cevaptan sonraki ilk "geçersiz" cevabının zamanı. */
  refusedSince: string | null;
  /** Lisans yönetim panelinden iptal edildi: ödeme gecikmesi değil, beklenmez. */
  revoked: boolean;
  paidUntil: string | null;
  lastOkAt: string | null;
  lastCheckAt: string | null;
}

const EMPTY: LicenseState = {
  refusedSince: null,
  revoked: false,
  paidUntil: null,
  lastOkAt: null,
  lastCheckAt: null,
};

/** Okunamayan tarih yok sayılır. */
function toMs(iso: unknown): number | null {
  const ms = typeof iso === 'string' ? Date.parse(iso) : NaN;
  return Number.isNaN(ms) ? null : ms;
}

export class LicenseGate {
  private state: LicenseState = EMPTY;

  constructor(private filePath: string, private now: () => number = Date.now) {}

  async load(): Promise<void> {
    try {
      this.state = { ...EMPTY, ...JSON.parse(await readFile(this.filePath, 'utf-8')) };
    } catch {
      // Dosya yok ya da bozuk: telefonlar açık kalır, ilk kontrol durumu yeniden kurar
    }
  }

  async report(report: LicenseReport): Promise<void> {
    const now = new Date(this.now()).toISOString();
    const next: LicenseState =
      report.result === 'valid'
        ? { ...EMPTY, paidUntil: report.paidUntil, lastOkAt: now, lastCheckAt: now }
        : { ...this.state, lastCheckAt: now };
    if (report.result === 'refused') {
      next.refusedSince ??= now;
      next.revoked = report.revoked;
    }
    this.state = next;
    try {
      await mkdir(dirname(this.filePath), { recursive: true });
      await writeFile(this.filePath, JSON.stringify(next, null, 2), 'utf-8');
    } catch {
      // Yazılamadıysa karar bellekte geçerli; yeniden başlatınca süre baştan başlar
    }
  }

  isBlocked(): boolean {
    const closeAt = this.closeAtMs();
    const lastCheck = toMs(this.state.lastCheckAt);
    return closeAt !== null && lastCheck !== null && lastCheck >= closeAt;
  }

  /** Durum düzelmezse telefonların kapanacağı an; hiç kontrol yapılmadıysa null. */
  phonesCloseAt(): string | null {
    const ms = this.closeAtMs();
    return ms === null ? null : new Date(ms).toISOString();
  }

  /** Telefona gösterilecek metin; telefonlar açıksa null. */
  phoneMessage(): string | null {
    if (!this.isBlocked()) return null;
    return toMs(this.state.refusedSince) !== null
      ? 'Kurumun BRY Takip aboneliği aktif değil. Kurum yetkilisi bilgisayardaki BRY Takip\'ten yenileyebilir. Yenilenince bu ekran kendiliğinden kalkar.'
      : 'Kurumun BRY Takip aboneliği 3 günden uzun süredir doğrulanamadı. Bilgisayarın internet bağlantısını kontrol edin. Bağlantı gelince bu ekran kendiliğinden kalkar.';
  }

  private closeAtMs(): number | null {
    const refusedSince = toMs(this.state.refusedSince);
    if (refusedSince !== null) return refusedSince + (this.state.revoked ? 0 : PHONE_GRACE_MS);
    const lastOk = toMs(this.state.lastOkAt);
    if (lastOk === null) return null;
    return Math.max(lastOk + OFFLINE_MIN_MS, toMs(this.state.paidUntil) ?? 0) + PHONE_GRACE_MS;
  }
}
