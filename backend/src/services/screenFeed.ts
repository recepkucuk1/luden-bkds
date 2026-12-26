/**
 * Veli ekranının listesi: kim, ne zaman okundu, girdi mi çıktı mı?
 *
 * Kurallar `dayReadings` (bütün gün: personel, tekrar, yön) ve `screenRows`
 * (süre, satır sınırı) içindedir; `ScreenFeed` yalnız listeyi bellekte taze tutar.
 */
import type { PollingService } from './polling.js';
import type { PresenceService, SnapshotPayload } from './presence.js';

/** Kapıda iki kez okunan çocuk "çıktı" gibi görünmesin. */
const REPEAT_MS = 5 * 60_000;
const VISIBLE_MS = 30 * 60_000;
/** Büyük kart + 8 satır. */
const MAX_ROWS = 9;

/** Yeni okuma haberi gelmese de liste bundan eskiyse yeniden kurulur. */
const REFRESH_MS = 30_000;
/** Liste bundan eskiyse gösterilmez. */
const MAX_LIST_AGE_MS = 2 * 60_000;
/** BKDS'den bu kadar süredir cevap yoksa liste gösterilmez (seyrek yoklamada 3 tur). */
const MAX_SILENCE_MS = 60_000;

/** null: kameranın yazdığı yön şüpheli, ekranda yalnız "Okundu" yazar. */
type Direction = 'entry' | 'exit' | null;

export interface Reading {
  id: string;
  person: string; // yalnız burada kullanılır, ekrana gitmez
  name: string; // BKDS'den maskeli gelir
  type: Direction;
  at: number;
}

/** Televizyona giden satır. Kişiyi tanıtan başka hiçbir alan eklenmemeli. */
export interface ScreenRow {
  id: string;
  name: string;
  type: Direction;
  time: string; // "14:02" (TR); televizyonun saatine güvenilmez
  minutesAgo: number;
}

/**
 * Günün okumalarından öğrencilerin gösterilecek okumaları.
 *
 * Kamera girişle çıkışı sık karıştırır, yön olduğu gibi yazılmaz: ilk okuma hep
 * giriştir (ana ekrandaki kural); sonrakinde kameranın yönü ancak bir öncekinin
 * tersiyse yazılır.
 */
export function dayReadings(
  snapshot: Pick<SnapshotPayload, 'presence' | 'recentActivities'>,
): Reading[] {
  const students = new Set(
    snapshot.presence
      .filter((p) => p.individual.individual_type === 1)
      .map((p) => p.individual.uuid),
  );
  const oldestFirst = snapshot.recentActivities
    .map((r) => ({ ...r, at: Date.parse(r.activity.activity_time) }))
    .sort((a, b) => a.at - b.at);

  const readings: Reading[] = [];
  const lastOf = new Map<string, Reading>();
  for (const { activity, individual, at } of oldestFirst) {
    if (!students.has(individual.uuid)) continue;
    const last = lastOf.get(individual.uuid);
    if (last && at - last.at < REPEAT_MS) continue;
    const reading: Reading = {
      id: activity.uuid,
      person: individual.uuid,
      name: individual.full_name,
      type: !last ? 'entry' : activity.activity_type === last.type ? null : activity.activity_type,
      at,
    };
    lastOf.set(individual.uuid, reading);
    readings.push(reading);
  }
  return readings;
}

/** `now` anında ekranda duracak satırlar, en yeni üstte. */
export function screenRows(readings: Reading[], now: number): ScreenRow[] {
  return readings
    .filter((r) => now - r.at <= VISIBLE_MS)
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_ROWS)
    .map(({ id, name, type, at }) => ({
      id,
      name,
      type,
      time: trClock(at),
      minutesAgo: Math.max(0, Math.floor((now - at) / 60_000)),
    }));
}

export function trClock(at: number): string {
  return new Date(at).toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Istanbul',
  });
}

export class ScreenFeed {
  private readings: Reading[] = [];
  private loadedAt = 0;
  private triedAt = 0;
  private running: Promise<void> | null = null;
  private again = false;

  /** `isActive`: şu an liste isteyen ekran var mı? Yoksa BKDS boşuna yoklanmaz. */
  constructor(
    private presence: Pick<PresenceService, 'getSnapshot'>,
    private polling: PollingService,
    isActive: () => boolean,
  ) {
    polling.on('snapshotReady', () => {
      if (isActive()) void this.refresh();
      else this.triedAt = 0; // ekran açılınca ilk istekte yenilensin
    });
  }

  /** `ok: false` = şu an güvenilir bilgi yok; eski liste doğruymuş gibi gösterilmez. */
  async read(now = Date.now()): Promise<{ ok: boolean; rows: ScreenRow[] }> {
    this.polling.hurry();
    if (!this.isBkdsFresh(now)) return { ok: false, rows: [] };
    if (now - this.triedAt > REFRESH_MS) {
      const refreshed = this.refresh();
      // Elde gösterilebilir liste varken bekletme: yenisi 2 sn sonraki istekte gider
      if (now - this.loadedAt > MAX_LIST_AGE_MS) await refreshed;
    }
    if (now - this.loadedAt > MAX_LIST_AGE_MS) return { ok: false, rows: [] };
    return { ok: true, rows: screenRows(this.readings, now) };
  }

  private isBkdsFresh(now: number): boolean {
    const { online, lastSuccessAt } = this.polling.getBryStatus();
    if (!online || !lastSuccessAt) return false;
    const limit = Math.max(MAX_SILENCE_MS, 3 * this.polling.getStats().currentDelayMs);
    return now - Date.parse(lastSuccessAt) <= limit;
  }

  /** Aynı anda tek yenileme. Sürerken yeni okuma gelirse bitince bir kez daha kurar. */
  private refresh(): Promise<void> {
    this.triedAt = Date.now();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.load().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async load(): Promise<void> {
    do {
      this.again = false;
      try {
        const snapshot = await this.presence.getSnapshot({ recentLimit: Infinity });
        // Hiç kimsenin kaydı gelmediyse "okunan olmadı" demek yanlış olur
        if (snapshot.missing.length > 0 && snapshot.presence.length === 0) continue;
        // Kaydı alınamayan kişi ekrandan düşmesin: önceki okumaları kalır
        const missing = new Set(snapshot.missing);
        this.readings = [
          ...this.readings.filter((r) => missing.has(r.person)),
          ...dayReadings(snapshot),
        ];
        this.loadedAt = Date.now();
      } catch {
        // Eldeki liste kalır; çok eskirse `read` göstermez
      }
    } while (this.again);
  }
}
