import { describe, expect, it } from 'vitest';
import { isInside, offersKeepCounting, stayMinutes } from './stay';

const at = (hm: string) => `2026-12-23T${hm}:00+03:00`;
const person = (first: string, last: string) => ({
  firstEntry: at(first),
  lastExit: first === last ? null : at(last),
  lastActivity: { activity_time: at(last) },
});

describe('stayMinutes', () => {
  it('ilk okumadan son okumaya kadar sayar', () => {
    expect(stayMinutes(person('10:59', '12:36'), Date.parse(at('18:00')))).toBe(97);
  });
  it('bugün tek okuması olan içeridedir, süre şu ana kadar işler', () => {
    expect(stayMinutes(person('16:00', '16:00'), Date.parse(at('17:10')))).toBe(70);
  });
  it('geçmiş günde tek okuma süre saymaz', () => {
    expect(stayMinutes(person('17:30', '17:30'), null)).toBe(0);
  });
});

describe('isInside — kişi sayfası ana ekranla aynı kuralı kullanır', () => {
  const read = (activity_type: string, time: string) => ({ activity_type, activity_time: `2026-12-24T${time}+03:00` });

  it('tek okuması olan içeridedir, okumanın yönü önemsiz', () => {
    expect(isInside([read('entry', '09:00:00')])).toBe(true);
    expect(isInside([read('exit', '09:00:00')])).toBe(true);
  });
  it('ikinci okuma çıkış sayılır, kamera "giriş" yazsa da', () => {
    expect(isInside([read('entry', '09:00:00'), read('entry', '10:30:00')])).toBe(false);
    expect(isInside([read('entry', '10:30:00'), read('exit', '09:00:00')])).toBe(false);
  });
  it('okuması olmayan içeride değildir', () => {
    expect(isInside([])).toBe(false);
  });
});

describe('offersKeepCounting — "Saymaya devam et" kimde görünür', () => {
  const card = (over: object = {}) => ({
    individual: { individual_type: 1 }, lastExit: at('09:00') as string | null, isContinued: false, ...over,
  });

  it('bugün çıkmış görünen öğrencide', () => {
    expect(offersKeepCounting(card(), true)).toBe(true);
  });
  it('sayımı sürdürülen öğrencide: durdurulabilsin', () => {
    expect(offersKeepCounting(card({ lastExit: null, isContinued: true }), true)).toBe(true);
  });
  it('zaten içeride olanda, personelde ve geçmiş günde görünmez', () => {
    expect(offersKeepCounting(card({ lastExit: null }), true)).toBe(false);
    expect(offersKeepCounting(card({ individual: { individual_type: 2 } }), true)).toBe(false);
    expect(offersKeepCounting(card(), false)).toBe(false);
  });
});
