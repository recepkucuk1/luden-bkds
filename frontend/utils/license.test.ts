import { describe, it, expect } from 'vitest';
import { isComputerBlocked, isLicenseCheckDue, licenseReport, phonesNotice, type LicenseSnapshot } from './license';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-26T09:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();

const TRIAL_END = '2026-12-30T00:00:00.000Z';
const PERIOD_END = '2027-01-20T00:00:00.000Z';

const lic = (over: Partial<LicenseSnapshot> = {}): LicenseSnapshot => ({
  key: 'BRY-TEST',
  status: 'ACTIVE',
  subStatus: 'ACTIVE',
  trialEndsAt: null,
  currentPeriodEnd: PERIOD_END,
  lastVerifiedAt: ago(0),
  ...over,
});

describe('sitenin cevabı arka uca nasıl bildirilir', () => {
  it('lisans girilmemişse bildirim yok', () => {
    expect(licenseReport(null)).toBeNull();
    expect(licenseReport(lic({ key: null }))).toBeNull();
  });

  it('aktif, onay bekleyen ve iptal edilip süresi devam eden abonelik geçerli', () => {
    for (const s of [lic(), lic({ status: 'PENDING' }), lic({ subStatus: 'CANCELED' })]) {
      expect(licenseReport(s)).toEqual({ result: 'valid', paidUntil: PERIOD_END });
    }
  });

  it('denemede ödenmiş son gün deneme sonudur', () => {
    const s = lic({ subStatus: 'TRIAL', trialEndsAt: TRIAL_END });
    expect(licenseReport(s)).toEqual({ result: 'valid', paidUntil: TRIAL_END });
  });

  it('biten deneme, biten abonelik, alınamayan ödeme, geçersiz ve başka cihazdaki anahtar geçersiz', () => {
    const cases = [
      lic({ status: 'SUBSCRIPTION_INVALID', subStatus: 'TRIAL' }),
      lic({ status: 'SUBSCRIPTION_INVALID', subStatus: 'EXPIRED' }),
      lic({ status: 'SUBSCRIPTION_INVALID', subStatus: 'PAST_DUE' }),
      lic({ status: 'EXPIRED' }),
      lic({ status: 'INVALID', subStatus: null }),
      lic({ status: 'WRONG_MACHINE', subStatus: null }),
      lic({ status: 'ACTIVE', subStatus: 'NONE' }),
    ];
    for (const s of cases) expect(licenseReport(s)).toEqual({ result: 'refused', revoked: false });
  });

  it('yönetim panelinden iptal ayrıca belirtilir', () => {
    expect(licenseReport(lic({ status: 'REVOKED', subStatus: null }))).toEqual({ result: 'refused', revoked: true });
  });

  it('tanınmayan cevap (sitenin hata gövdesi) ne geçerli ne geçersiz sayılır', () => {
    expect(licenseReport(lic({ status: 429 as any, subStatus: null }))).toEqual({ result: 'unreachable' });
  });

  it('siteye ulaşılamadıysa önceki abonelik durumu ne olursa olsun "ulaşılamadı"', () => {
    for (const subStatus of ['ACTIVE', 'EXPIRED', null] as const) {
      expect(licenseReport(lic({ status: 'NETWORK_ERROR', subStatus }))).toEqual({ result: 'unreachable' });
    }
  });
});

describe('bilgisayar ekranının engeli', () => {
  it('lisans girilmemişse ya da geçerliyse engel yok', () => {
    for (const s of [null, lic({ key: null, status: 'INVALID' }), lic(), lic({ status: 'PENDING' }), lic({ subStatus: 'CANCELED' }), lic({ subStatus: 'TRIAL' })]) {
      expect(isComputerBlocked(s, NOW)).toBe(false);
    }
  });

  it('geçersiz cevapta beklemeden engellenir', () => {
    for (const status of ['INVALID', 'REVOKED', 'WRONG_MACHINE', 'EXPIRED', 'SUBSCRIPTION_INVALID'] as const) {
      expect(isComputerBlocked(lic({ status }), NOW), status).toBe(true);
    }
    for (const subStatus of ['EXPIRED', 'PAST_DUE', 'NONE'] as const) {
      expect(isComputerBlocked(lic({ subStatus }), NOW), subStatus).toBe(true);
    }
  });

  it('internet yokken 24 saat açık kalır', () => {
    const offline = (over: Partial<LicenseSnapshot>) => lic({ status: 'NETWORK_ERROR', ...over });
    expect(isComputerBlocked(offline({ lastVerifiedAt: ago(24 * HOUR) }), NOW)).toBe(false);
    expect(isComputerBlocked(offline({ lastVerifiedAt: ago(24 * HOUR + 1) }), NOW)).toBe(true);
    expect(isComputerBlocked(offline({ lastVerifiedAt: null }), NOW)).toBe(true);
    expect(isComputerBlocked(offline({ subStatus: 'EXPIRED' }), NOW)).toBe(true);
  });
});

describe('siteye ne zaman yeniden sorulur', () => {
  it('lisans yoksa sorulmaz', () => {
    expect(isLicenseCheckDue(null, NOW)).toBe(false);
    expect(isLicenseCheckDue(lic({ key: null }), NOW)).toBe(false);
  });

  it('geçerliyse saatte bir', () => {
    expect(isLicenseCheckDue(lic({ lastVerifiedAt: ago(HOUR) }), NOW)).toBe(false);
    expect(isLicenseCheckDue(lic({ lastVerifiedAt: ago(HOUR + 1) }), NOW)).toBe(true);
    expect(isLicenseCheckDue(lic({ lastVerifiedAt: null }), NOW)).toBe(true);
    expect(isLicenseCheckDue(lic({ lastVerifiedAt: 'bozuk' }), NOW)).toBe(true);
  });

  it('geçersizse ya da ulaşılamadıysa her fırsatta: ödeme yapılınca telefonlar beklemesin', () => {
    expect(isLicenseCheckDue(lic({ status: 'SUBSCRIPTION_INVALID', subStatus: 'EXPIRED' }), NOW)).toBe(true);
    expect(isLicenseCheckDue(lic({ status: 'NETWORK_ERROR' }), NOW)).toBe(true);
  });
});

describe('bilgisayardaki engel ekranında telefon satırı', () => {
  it('kapanacağı günü Türkiye gününe göre yazar', () => {
    const at = '2026-12-28T21:30:00.000Z'; // TR'de 29 Aralık 00:30
    expect(phonesNotice({ phonesBlocked: false, phonesCloseAt: at }))
      .toBe('Bu durum sürerse eşli telefonlar ve veli ekranı 29 Aralık Salı günü kapanacak.');
  });

  it('kapandıysa söyler', () => {
    expect(phonesNotice({ phonesBlocked: true, phonesCloseAt: '2026-12-28T21:30:00.000Z' }))
      .toBe('Eşli telefonlar ve veli ekranı da kapalı.');
  });

  it('bilgi yoksa satır yok', () => {
    expect(phonesNotice(null)).toBeNull();
    expect(phonesNotice({ phonesBlocked: false, phonesCloseAt: null })).toBeNull();
  });
});
