import { describe, it, expect } from 'vitest';
import { addDays, axisTicks, daySessions, daySummary, isSoon, lessonSpans, lessonTimes, maskedParts, rulerFills } from './dayView';

describe('rulerFills — 40/90/140 dk cetveli', () => {
  it('bölmeler sırayla dolar', () => {
    expect(rulerFills(0)).toEqual([0, 0, 0]);
    expect(rulerFills(20)).toEqual([0.5, 0, 0]);
    expect(rulerFills(40)).toEqual([1, 0, 0]);
    expect(rulerFills(65)).toEqual([1, 0.5, 0]);
    expect(rulerFills(140)).toEqual([1, 1, 1]);
    expect(rulerFills(300)).toEqual([1, 1, 1]);
  });
});

describe('lessonTimes — cetvelin altındaki saatler', () => {
  const at = (hms: string) => Date.parse(`2026-12-24T${hms}+03:00`);
  const times = (hms: string) => lessonTimes(`2026-12-24T${hms}+03:00`).map((iso) => Date.parse(iso));

  it('girişten 40, 90 ve 140 dk sonrası', () => {
    expect(times('10:52:00')).toEqual([at('11:32:00'), at('12:22:00'), at('13:12:00')]);
  });
  it('yazan saatte ders kesin dolmuştur: girişin saniyesi varsa sonraki dakikaya çıkar', () => {
    const [first] = times('10:52:48.865141');
    expect(first).toBe(at('11:33:00'));
    const stay = (first - at('10:52:48.865')) / 60000;
    expect(rulerFills(stay)[0]).toBe(1);
  });
});

describe('lessonSpans — çizelgedeki renkli parçalar', () => {
  it('her ders eşiğinde yeni parça başlar', () => {
    expect(lessonSpans(600, 750)).toEqual([
      { start: 600, end: 640, level: 0 },
      { start: 640, end: 690, level: 1 },
      { start: 690, end: 740, level: 2 },
      { start: 740, end: 750, level: 3 },
    ]);
  });
  it('tam eşikte boş parça üretmez', () => {
    expect(lessonSpans(600, 640)).toEqual([{ start: 600, end: 640, level: 0 }]);
  });
});

describe('axisTicks', () => {
  it('uçlar her zaman var, aradakiler sığacak kadar', () => {
    expect(axisTicks(8, 19, 6)).toEqual([8, 10, 12, 14, 16, 19]);
    expect(axisTicks(8, 18, 12)).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(axisTicks(8, 18, 6)).toEqual([8, 10, 12, 14, 16, 18]);
  });
});

describe('maskedParts', () => {
  it('yıldız sayısını korur', () => {
    expect(maskedParts('AYŞ****KAN')).toEqual([
      { text: 'AYŞ', hidden: 0 },
      { text: '', hidden: 4 },
      { text: 'KAN', hidden: 0 },
    ]);
  });
  it('maskesiz ismi olduğu gibi bırakır', () => {
    expect(maskedParts('AYŞE KAN')).toEqual([{ text: 'AYŞE KAN', hidden: 0 }]);
    expect(maskedParts('')).toEqual([]);
  });
});

describe('isSoon', () => {
  it('yalnız içerideki kişide, 5 dk ve altında', () => {
    expect(isSoon(5, true)).toBe(true);
    expect(isSoon(6, true)).toBe(false);
    expect(isSoon(2, false)).toBe(false);
    expect(isSoon(null, true)).toBe(false);
  });
});

describe('daySummary', () => {
  const at = (hhmm: string) => `2026-12-24T${hhmm}:00+03:00`;
  const person = (type: number, first: string | null, last: string | null) => ({
    individual: { individual_type: type },
    firstEntry: first && at(first),
    lastExit: last && at(last),
    lastActivity: { activity_time: at(last ?? first ?? '08:00') },
  });
  const now = Date.parse(at('15:00'));
  const people = [
    person(1, '13:00', '14:40'), // 100 dk → 2 ders
    person(1, '14:00', null), // içeride, 60 dk → 1 ders
    person(2, '08:30', null), // personel içeride, dersi yok
  ];

  it('bugün: tek okuması olan içeride, ders yalnız öğrenciden', () => {
    expect(daySummary({ isToday: true, presence: people }, now)).toEqual({ inside: 2, lessons: 3 });
  });
  it('geçmiş gün: kimse içeride değil, tek okuma 0 ders', () => {
    expect(daySummary({ isToday: false, presence: people }, now)).toEqual({ inside: 0, lessons: 2 });
  });
});

describe('addDays', () => {
  it('ay ve yıl sınırını geçer', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('daySessions — takvim günü ana ekranla aynı sayıyı verir', () => {
  const person = (first: string, last: string | null, type = 1) => ({
    individual: { uuid: 'u1', full_name: 'ÖRN****KAN', individual_type: type },
    firstEntry: `2026-12-23T${first}+03:00`,
    lastExit: last && `2026-12-23T${last}+03:00`,
    lastActivity: { activity_time: `2026-12-23T${last ?? first}+03:00` },
  });
  const at = (time: string) => Date.parse(`2026-12-23T${time}+03:00`);

  it('39 dk 20 sn kalan 1 ders almaz (saat farkı 40 dk görünse de)', () => {
    const p = person('09:00:50', '09:40:10');
    expect(daySessions([p], null)[0].lessons).toBe(0);
    expect(daySummary({ isToday: false, presence: [p] }, 0).lessons).toBe(0);
  });
  it('içerideki kişide de saniye sayılır', () => {
    const p = person('09:00:50', null);
    expect(daySessions([p], at('10:30:10'))[0]).toMatchObject({ lessons: 1, ongoing: true, single: false });
  });
  it('kısa kalışta gerçek çıkış saatini verir', () => {
    expect(daySessions([person('09:00:00', '09:02:00')], null)[0]).toMatchObject({ startMin: 540, endMin: 542 });
  });
  it('geçmiş günde tek okuma: ders yok, bitişi başlangıcıyla aynı', () => {
    expect(daySessions([person('09:00:00', null)], null)[0]).toMatchObject({
      single: true, ongoing: false, lessons: 0, startMin: 540, endMin: 540,
    });
  });
  it('personele ders hesaplanmaz', () => {
    expect(daySessions([person('09:00:00', '16:00:00', 2)], null)[0].lessons).toBe(0);
  });
});
