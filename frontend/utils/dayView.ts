/**
 * Ekranda çizim için türetilen değerler (cetvel, gün çizelgesi, özet sayıları).
 * Hesap kuralları burada değil: süre `stayMinutes`, ders `lessonsFromMinutes`.
 */
import { LESSON_THRESHOLDS, lessonsFromMinutes } from '../composables/useLessons';
import { isoToTrMinutes, type SessionInput } from './calendar';
import { stayMinutes } from './stay';

/** Ana ekrandaki liste sırası. */
export type SortMode = 'last' | 'first' | 'lessons' | 'alpha';

/** Sonraki derse bu kadar dakika ya da daha az kalan içerideki kişi vurgulanır. */
const SOON_MINUTES = 5;

/** Üç bölmeli cetvelin dolulukları (0-1): 0-40, 40-90, 90-140 dk. */
export function rulerFills(minutes: number): number[] {
  return LESSON_THRESHOLDS.map((limit, i) => {
    const from = i === 0 ? 0 : LESSON_THRESHOLDS[i - 1];
    return Math.max(0, Math.min(1, (minutes - from) / (limit - from)));
  });
}

/**
 * Cetvelin bölmelerinin dolduğu anlar (ISO): girişten 40, 90 ve 140 dk sonrası.
 * Girişin saniyesi varsa sonraki dakikaya çıkar: yazan saatte ders kesin dolmuş
 * olsun, o saatte çıkan öğrencinin dersi 39 dk 50 sn'de kalmasın.
 */
export function lessonTimes(firstEntry: string): string[] {
  const minute = 60_000;
  const start = Date.parse(firstEntry);
  return LESSON_THRESHOLDS.map((limit) =>
    new Date(Math.ceil((start + limit * minute) / minute) * minute).toISOString(),
  );
}

export interface LessonSpan {
  start: number;
  end: number;
  /** O aralıkta kazanılmış ders sayısı (0-3). */
  level: number;
}

/** Bir öğrencinin kaldığı süreyi ders eşiklerinden böler (gün içi dakika). */
export function lessonSpans(startMin: number, endMin: number): LessonSpan[] {
  const cuts = [startMin, ...LESSON_THRESHOLDS.map((t) => startMin + t), Infinity];
  const spans: LessonSpan[] = [];
  for (let level = 0; level < cuts.length - 1; level++) {
    const end = Math.min(endMin, cuts[level + 1]);
    if (end > cuts[level]) spans.push({ start: cuts[level], end, level });
  }
  return spans;
}

/** Çizelge ekseninde yazılacak saatler: iki uç ve arada sığacak kadarı. */
export function axisTicks(startHour: number, endHour: number, maxLabels: number): number[] {
  const span = endHour - startHour;
  let step = 1;
  while (Math.floor(span / step) + 1 > maxLabels) step++;
  const ticks: number[] = [];
  for (let h = startHour; h <= endHour; h += step) ticks.push(h);
  if (ticks[ticks.length - 1] !== endHour) {
    if (ticks.length > 1) ticks.pop();
    ticks.push(endHour);
  }
  return ticks;
}

/** Takvim gününü kaydırır (YYYY-MM-DD). */
export function addDays(date: string, delta: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

export interface NamePart {
  text: string;
  /** Maskelenmiş harf sayısı; 0 ise `text` gösterilir. */
  hidden: number;
}

/** "AYŞ****KAN" → parçalar. Yıldız sayısı korunur, benzer isimler karışmasın. */
export function maskedParts(name: string): NamePart[] {
  return name
    .split(/(\*+)/)
    .filter(Boolean)
    .map((p) => (p.startsWith('*') ? { text: '', hidden: p.length } : { text: p, hidden: 0 }));
}

export function isSoon(minutesToNextLesson: number | null, isInside: boolean): boolean {
  return isInside && minutesToNextLesson !== null && minutesToNextLesson <= SOON_MINUTES;
}

type StayInput = Parameters<typeof stayMinutes>[0];

/** Ana ekranın üst sayıları: şu an içeride olanlar ve günün toplam dersi. */
export function daySummary(
  day: { isToday: boolean; presence: Array<StayInput & { individual: { individual_type: number } }> },
  now: number,
): { inside: number; lessons: number } {
  let inside = 0;
  let lessons = 0;
  for (const p of day.presence) {
    if (!p.firstEntry) continue;
    if (day.isToday && !p.lastExit) inside++;
    if (p.individual.individual_type === 1) {
      lessons += lessonsFromMinutes(stayMinutes(p, day.isToday ? now : null)).lessons;
    }
  }
  return { inside, lessons };
}

interface PresenceInput extends StayInput {
  individual: { uuid: string; full_name: string; individual_type: number };
}

/**
 * Gün çizelgesinin satırları. `now`: bugünse "şu an" (ms), geçmiş günde null.
 * Dakikalar yalnız çizim ve saat yazısı içindir. Ders gerçek süreden sayılır:
 * saniyesi atılmış iki saatin farkı 39 dk 20 sn'yi 40 dk gösterebilir.
 */
export function daySessions(presence: PresenceInput[], now: number | null): SessionInput[] {
  return presence
    .filter((p) => p.firstEntry)
    .map((p) => {
      const ongoing = !p.lastExit && now !== null;
      const startMin = isoToTrMinutes(p.firstEntry!);
      const endIso = ongoing ? new Date(now).toISOString() : p.lastActivity.activity_time;
      return {
        uuid: p.individual.uuid,
        name: p.individual.full_name,
        type: p.individual.individual_type,
        startMin,
        endMin: Math.max(startMin, isoToTrMinutes(endIso)),
        ongoing,
        single: !p.lastExit && now === null,
        lessons: p.individual.individual_type === 1 ? lessonsFromMinutes(stayMinutes(p, now)).lessons : 0,
      };
    });
}
