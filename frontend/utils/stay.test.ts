import { describe, expect, it } from 'vitest';
import { stayMinutes } from './stay';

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
