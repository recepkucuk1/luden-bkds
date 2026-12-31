/**
 * "Saymaya devam et": çıkmış görünen öğrencinin sayımını elle sürdürür.
 *
 * İki kamera aynı anda okuyunca ya da çocuk dersin ortasında kameranın önünden
 * geçince ana ekranın kuralı ikinci okumayı çıkış sayar. Düğmeye basılınca o okuma
 * çıkış sayılmaz.
 *
 * Yalnız hangi okumanın sürdürüldüğü saklanır. Daha yeni bir okuma gelince ya da gün
 * değişince sayım kendiliğinden biter; silmeyi hatırlaması gereken bir yer yoktur.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const turkishDay = (ms: number) =>
  new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });

export class KeepCounting {
  /** Kişi (uuid) → sürdürülen okumanın saati (ISO). */
  private readings = new Map<string, string>();

  constructor(private filePath: string, private now: () => number = Date.now) {}

  async load(): Promise<void> {
    try {
      const file: unknown = JSON.parse(await readFile(this.filePath, 'utf-8'));
      this.readings = new Map(
        Object.entries(file ?? {}).filter(
          ([, time]) => typeof time === 'string' && !Number.isNaN(Date.parse(time)),
        ),
      );
    } catch {
      // Dosya yok ya da bozuk: kimsenin sayımı sürdürülmez, düğmeye yeniden basılır
    }
  }

  /** `readingTime`: çıkış gibi görünen, sayımın üstünden süreceği okuma. */
  async start(uuid: string, readingTime: string): Promise<void> {
    this.readings.set(uuid, readingTime);
    await this.persist();
  }

  async stop(uuid: string): Promise<void> {
    this.readings.delete(uuid);
    await this.persist();
  }

  /** `lastReading`: kişinin bilinen son okuması. Sürdürülenden yeniyse sayım bitmiştir. */
  isActive(uuid: string, lastReading: string): boolean {
    const kept = this.readings.get(uuid);
    return kept !== undefined && Date.parse(lastReading) <= Date.parse(kept);
  }

  private async persist(): Promise<void> {
    const today = turkishDay(this.now());
    for (const [uuid, time] of this.readings) {
      if (turkishDay(Date.parse(time)) !== today) this.readings.delete(uuid);
    }
    try {
      await mkdir(dirname(this.filePath), { recursive: true });
      await writeFile(this.filePath, JSON.stringify(Object.fromEntries(this.readings), null, 2), 'utf-8');
    } catch {
      // Yazılamadıysa sayım bellekte sürer; yalnız uygulama yeniden açılınca kaybolur
    }
  }
}
