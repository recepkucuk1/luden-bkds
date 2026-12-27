/**
 * Sitenin (brytakip.com) lisans cevabını yorumlayan saf kurallar.
 *
 * İki ayrı karar var: bilgisayar ekranı hemen engellenir (`isComputerBlocked`),
 * telefonlar için sonuç arka uca bildirilir (`licenseReport`) ve süreyi orası
 * tutar (backend/src/services/licenseGate.ts).
 */

import { formatDayTr } from './calendar';

export type LicenseRemoteStatus =
  | 'ACTIVE'
  | 'PENDING'
  | 'EXPIRED'
  | 'REVOKED'
  | 'INVALID'
  | 'WRONG_MACHINE'
  | 'SUBSCRIPTION_INVALID' // trial bitti veya abonelik EXPIRED/PAST_DUE
  | 'NETWORK_ERROR';

export type SubscriptionStatus =
  | 'TRIAL'
  | 'ACTIVE'
  | 'CANCELED'
  | 'EXPIRED'
  | 'PAST_DUE'
  | 'NONE'; // backend subscription bulamadı

/** Kararlar için gereken alanlar. */
export interface LicenseSnapshot {
  key: string | null;
  status: LicenseRemoteStatus;
  subStatus: SubscriptionStatus | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  lastVerifiedAt: string | null;
}

/** Arka ucun beklediği bildirim (backend LicenseReport ile aynı). */
export type LicenseReport =
  | { result: 'valid'; paidUntil: string | null }
  | { result: 'refused'; revoked: boolean }
  | { result: 'unreachable' };

const VALID_RECHECK_MS = 60 * 60 * 1000; // iptaller makul süre içinde yakalansın
const COMPUTER_OFFLINE_MS = 24 * 60 * 60 * 1000;

const VALID_LICENSE: LicenseRemoteStatus[] = ['ACTIVE', 'PENDING'];
const REFUSED_LICENSE: LicenseRemoteStatus[] = [
  'INVALID', 'REVOKED', 'WRONG_MACHINE', 'EXPIRED', 'SUBSCRIPTION_INVALID',
];
const REFUSED_SUBSCRIPTION: SubscriptionStatus[] = ['EXPIRED', 'PAST_DUE', 'NONE'];

function isRefused(s: LicenseSnapshot): boolean {
  return (
    REFUSED_LICENSE.includes(s.status) ||
    (s.subStatus !== null && REFUSED_SUBSCRIPTION.includes(s.subStatus))
  );
}

/** Son kontrolün arka uca bildirilecek sonucu; lisans girilmemişse null. */
export function licenseReport(s: LicenseSnapshot | null): LicenseReport | null {
  if (!s?.key) return null;
  // subStatus son başarılı cevaptan kalmadır, bu kontrolün sonucu değildir
  if (s.status === 'NETWORK_ERROR') return { result: 'unreachable' };
  if (isRefused(s)) return { result: 'refused', revoked: s.status === 'REVOKED' };
  if (!VALID_LICENSE.includes(s.status)) return { result: 'unreachable' }; // sitenin hata gövdesi
  return { result: 'valid', paidUntil: s.subStatus === 'TRIAL' ? s.trialEndsAt : s.currentPeriodEnd };
}

/**
 * Bilgisayar ekranı engellensin mi? Geçersiz cevapta hemen; internet yoksa son
 * başarılı kontrolden 24 saat sonra. Lisans girilmemişse engel yok.
 */
export function isComputerBlocked(s: LicenseSnapshot | null, now: number): boolean {
  if (!s?.key) return false;
  if (isRefused(s)) return true;
  if (s.status !== 'NETWORK_ERROR') return false;
  if (!s.lastVerifiedAt) return true;
  return now - Date.parse(s.lastVerifiedAt) > COMPUTER_OFFLINE_MS;
}

/** Siteye yeniden sorma zamanı geldi mi? Son cevap geçerli değilse her fırsatta. */
export function isLicenseCheckDue(s: LicenseSnapshot | null, now: number): boolean {
  const last = licenseReport(s);
  if (!last) return false;
  if (last.result !== 'valid') return true;
  return !(now - Date.parse(s!.lastVerifiedAt ?? '') <= VALID_RECHECK_MS);
}

/** Arka ucun telefonlar hakkındaki kararı (`POST /api/license/report` cevabı). */
export interface PhonesState {
  phonesBlocked: boolean;
  phonesCloseAt: string | null;
}

/** Bilgisayardaki engel ekranına eklenen satır; bilinmiyorsa null. */
export function phonesNotice(phones: PhonesState | null): string | null {
  if (phones?.phonesBlocked) return 'Eşli telefonlar ve veli ekranı da kapalı.';
  if (!phones?.phonesCloseAt) return null;
  const day = new Date(phones.phonesCloseAt).toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
  return `Bu durum sürerse eşli telefonlar ve veli ekranı ${formatDayTr(day)} günü kapanacak.`;
}
