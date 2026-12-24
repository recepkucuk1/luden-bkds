import { describe, it, expect } from 'vitest';
import { addDays, axisTicks, daySummary, isSoon, lessonSpans, maskedParts, rulerFills } from './dayView';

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
