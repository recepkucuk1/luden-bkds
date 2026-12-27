import { describe, it, expect } from 'vitest';
import { connectionState, isSilent, outageNotice, WS_SILENCE_LIMIT_MS, type BryStatus } from './connection';

const ok = { error: null, wsConnected: true, bryOnline: true };

describe('bağlantı durumu yazısı', () => {
  it('her şey yolundaysa Canlı', () => {
    expect(connectionState(ok)).toEqual({ label: 'Canlı', tone: 'green' });
  });

  it('BKDS sunucusu düştüyse, telefon bağlantısı sağlam olsa da Canlı demez', () => {
    expect(connectionState({ ...ok, bryOnline: false })).toEqual({
      label: 'Kesinti',
      tone: 'red',
    });
  });

  it('nedeni biliniyorsa genel hata yerine kesintiyi söyler', () => {
    expect(connectionState({ ...ok, error: 'x', bryOnline: false }).label).toBe('Kesinti');
  });

  it('liste alınamadıysa Bağlantı kesik', () => {
    expect(connectionState({ ...ok, error: 'x' }).label).toBe('Bağlantı kesik');
  });

  it('bilgisayara bağlantı yokken eski BKDS bilgisine güvenmez', () => {
    expect(connectionState({ error: null, wsConnected: false, bryOnline: false })).toEqual({
      label: 'Bekleniyor',
      tone: 'amber',
    });
  });
});

describe('sessiz bağlantı', () => {
  it('uzun süre hiç mesaj gelmeyen bağlantı kopmuş sayılır', () => {
    expect(isSilent(0, WS_SILENCE_LIMIT_MS)).toBe(false);
    expect(isSilent(0, WS_SILENCE_LIMIT_MS + 1)).toBe(true);
  });
});

describe('kesinti açıklaması', () => {
  const now = new Date('2026-12-24T13:00:00Z');
  const notice = (status: Partial<BryStatus>, at = now, onComputer = true) =>
    outageNotice({ online: false, lastSuccessAt: null, ...status }, at, onComputer);

  it('listenin hangi saatten kaldığını söyler', () => {
    expect(notice({ lastSuccessAt: '2026-12-24T12:53:10.787Z' }).detail).toContain('15:53');
  });

  it('son okuma bugün değilse günü de yazar', () => {
    const morning = new Date('2026-12-24T06:00:00Z');
    expect(notice({ lastSuccessAt: '2026-12-23T15:10:00Z' }, morning).detail).toContain('23 Aralık 18:10');
  });

  it('hiç veri alınamadıysa saat uydurmaz', () => {
    const { detail, macSteps } = notice({});
    expect(detail).not.toMatch(/\d/);
    expect(detail).toContain('BRY sunucusu');
    expect(macSteps).toBe(false);
  });

  it('Mac engelinde sunucuya baktırmaz, bilgisayarda adımları gösterir', () => {
    const n = notice({ macBlocked: true, lastSuccessAt: '2026-12-24T12:53:10.787Z' });
    expect(n.title).toContain('Mac');
    expect(n.detail).toContain('15:53');
    expect(n.detail).not.toContain('BRY sunucusu açık mı');
    expect(n.macSteps).toBe(true);
  });

  it('Mac engelinde telefonu bilgisayara yönlendirir', () => {
    const n = notice({ macBlocked: true }, now, false);
    expect(n.detail).toContain('bilgisayarda');
    expect(n.macSteps).toBe(false);
  });
});
