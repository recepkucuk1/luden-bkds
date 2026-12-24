/**
 * Presence (anlık durum) servisi
 *
 * Sorumluluk: BRY ham verisini telefon UI'ı için zenginleştirilmiş
 * forma dönüştürmek.
 *
 *  - "Şu an içeride mi?" hesabı (son aktivite entry mi exit mi?)
 *  - İsim ekleme (cache'den)
 *  - Sayım (içerideki birey sayısı)
 *  - Son N hareket
 */

import type { InnovaBryAdapter } from '../adapters/innova.js';
import type { CacheService } from './cache.js';
import { calculateLessons } from './lessons.js';
import type {
  InnovaIndividual,
  InnovaActivity,
  InnovaDailySummary,
  PresenceItem,
  RecentActivityItem,
} from '../types/innova.js';

export interface SnapshotPayload {
  generatedAt: string;
  date: string;               // hangi günün snapshot'ı (YYYY-MM-DD, TR günü)
  isToday: boolean;           // o gün TR'de bugün mü? (UI canlı/geçmiş ayrımı için)
  todayCount: number;         // o gün toplam kaç kişi gelmiş (özet count)
  presence: PresenceItem[];   // birey-bazlı durum (en son hareket önce)
  recentActivities: RecentActivityItem[];  // son N hareket (en yeni önce)
  manualMatchToday: number;   // o gün kaç kişi manuel eşleştirilmiş
  hourlyDistribution: number[]; // 24 eleman, her saatin (0-23 TR) toplam aktivite sayısı
}

/**
 * ISO zaman → TR saat dilimindeki saat (0-23).
 */
function trHour(iso: string): number {
  const hourStr = new Date(iso).toLocaleString('en-CA', {
    hour: '2-digit',
    hour12: false,
    timeZone: 'Europe/Istanbul',
  });
  return parseInt(hourStr, 10);
}

/**
 * Verilen tarih TR'de bugün mü?
 */
export function isTodayInTurkey(date: string): boolean {
  const trToday = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
  return date === trToday;
}

/** ISO zaman → TR günü (YYYY-MM-DD). */
function turkishDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
}

function turkishToday(): string {
  return turkishDay(new Date().toISOString());
}

/**
 * YYYY-MM-DD + delta gün → YYYY-MM-DD (TR günü). T12 sabitlemesi TZ edge case'i önler.
 */
function shiftDateStr(date: string, deltaDays: number): string {
  const d = new Date(`${date}T12:00:00+03:00`);
  d.setDate(d.getDate() + deltaDays);
  return d.toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
}

const byTime = (a: string, b: string) => Date.parse(a) - Date.parse(b);

export interface WeekStats {
  startDate: string;
  endDate: string;
  totalIndividuals: number;   // hafta boyunca gelen farklı birey sayısı (union)
  dailyCounts: { date: string; count: number }[];  // her gün kaç kişi (sparkline için)
}

export interface CalendarMonthDay {
  date: string;       // YYYY-MM-DD (TR günü)
  students: number;   // o gün gelen, individual_type===1 olan benzersiz birey sayısı
  lessons: number;    // o gün öğrencilerin toplam ders sayısı
  isToday: boolean;
}

export interface CalendarMonthPayload {
  month: string;      // YYYY-MM
  today: string;      // YYYY-MM-DD (TR)
  days: CalendarMonthDay[];
}

export interface IndividualMonthDay {
  date: string;
  lessons: number;
  firstEntry: string;
  lastExit: string | null;
  durationMinutes: number | null;
}

export interface IndividualMonthPayload {
  uuid: string;
  month: string;
  fullName: string;
  individualType: number;
  days: IndividualMonthDay[];  // yalnız geldiği günler
}

export class PresenceService {
  constructor(
    private adapter: InnovaBryAdapter,
    private cache: CacheService,
  ) {}

  /**
   * Anasayfanın ihtiyacı olan tüm veriyi tek bir snapshot olarak döner.
   * `date` verilmezse bugün; verilirse o gün için geçmişe bakış.
   *
   * Bugün için: kısa-TTL activities cache + polling servisinin akıllı invalidation'ı.
   * Geçmiş gün için: uzun-TTL historicalActivities cache (statik veri).
   */
  async getSnapshot(opts?: { recentLimit?: number; date?: string }): Promise<SnapshotPayload> {
    const recentLimit = opts?.recentLimit ?? 10;
    const date = opts?.date && /^\d{4}-\d{2}-\d{2}$/.test(opts.date)
      ? opts.date
      : turkishToday();
    const isToday = isTodayInTurkey(date);

    // 1. O günün toplam özeti
    const summary = await this.adapter.getFullActivitySummary(isToday ? undefined : date);
    const uuids = summary.results.map((r) => r.individual_uuid);

    // 2. Tüm bireylerin meta bilgisini cache'ten/INNOVA'dan al (paralel)
    const individuals = await this.cache.getIndividuals(uuids);

    // 3. Her bireyin aktivitelerini al (bugün vs geçmiş için ayrı cache)
    const activitiesMap = new Map<string, InnovaActivity[]>();
    await Promise.all(
      uuids.map(async (uuid) => {
        try {
          const acts = isToday
            ? await this.cache.getActivities(uuid)
            : await this.cache.getActivitiesForDate(uuid, date);
          activitiesMap.set(uuid, acts);
        } catch {
          activitiesMap.set(uuid, []);
        }
      }),
    );

    // 4. Presence hesabı: her birey için son aktivite entry mi exit mi?
    const presence: PresenceItem[] = [];

    const summaryByUuid = new Map(summary.results.map((r) => [r.individual_uuid, r]));

    for (const uuid of uuids) {
      const ind = individuals.get(uuid);
      const acts = activitiesMap.get(uuid) ?? [];
      if (!ind || acts.length === 0) continue;

      // Sort DESC by activity_time (en yeni başta)
      const sorted = [...acts].sort((a, b) =>
        b.activity_time.localeCompare(a.activity_time),
      );
      const last = sorted[0];

      // İlk okuma → "ilk giriş", son okuma → "son çıkış"; okumanın yönüne bakılmaz.
      // BKDS özetinin first_entry'si yalnız "giriş", last_exit'i yalnız "çıkış"
      // yönlü okumaları sayar. Kamera yönü karıştırınca (ilk okuma "çıkış") oradan
      // hesaplanan süre kısa kalır, ders eksik çıkar → okumaların kendisi esas.
      // Özet yalnız listede olmayan daha eski bir okuma varsa diye katılıyor.
      //
      // Tek okuma varsa çıkış henüz olmamıştır: lastExit null → UI "içeride" der.
      const sum = summaryByUuid.get(uuid);
      const firstEntry = [sum?.first_entry, sorted[sorted.length - 1].activity_time]
        .filter((t): t is string => !!t)
        .sort(byTime)[0];
      const lastExit = last.activity_time !== firstEntry ? last.activity_time : null;

      presence.push({
        individual: ind,
        lastActivity: last,
        todayActivityCount: acts.length,
        firstEntry,
        lastExit,
        hasManualMatch: !!sum?.has_manuel_match,
      });
    }

    // Son hareket eden üste
    presence.sort((a, b) => {
      return b.lastActivity.activity_time.localeCompare(a.lastActivity.activity_time);
    });

    // 5. Son N hareket (tüm bireyler arası, zaman bazlı)
    const allActivities: { act: InnovaActivity; ind: InnovaIndividual }[] = [];
    for (const uuid of uuids) {
      const ind = individuals.get(uuid);
      if (!ind) continue;
      for (const act of activitiesMap.get(uuid) ?? []) {
        allActivities.push({ act, ind });
      }
    }
    allActivities.sort((a, b) =>
      b.act.activity_time.localeCompare(a.act.activity_time),
    );
    const recentActivities: RecentActivityItem[] = allActivities
      .slice(0, recentLimit)
      .map(({ act, ind }) => ({
        activity: act,
        individual: { uuid: ind.uuid, full_name: ind.full_name },
      }));

    // 6. Manuel eşleştirme sayısı (kamera doğrulaması metriği)
    const manualMatchToday = summary.results.filter((r) => r.has_manuel_match).length;

    // 7. Saatlik dağılım — her saat (TR, 0-23) kaç aktivite
    const hourlyDistribution = new Array(24).fill(0);
    for (const acts of activitiesMap.values()) {
      for (const act of acts) {
        hourlyDistribution[trHour(act.activity_time)]++;
      }
    }

    return {
      generatedAt: new Date().toISOString(),
      date,
      isToday,
      todayCount: summary.count,
      presence,
      recentActivities,
      manualMatchToday,
      hourlyDistribution,
    };
  }

  /**
   * Verilen günün manuel eşleşmelerinin tam listesi.
   * is_matched_manually=true olan tüm aktiviteler + benzerlik skoru.
   * Snapshot'ın recentActivities'inden farklı: tüm gün, sınırsız.
   */
  async getManualMatches(opts?: { date?: string }): Promise<{
    date: string;
    isToday: boolean;
    matches: Array<{
      activity: InnovaActivity;
      individual: Pick<InnovaIndividual, 'uuid' | 'full_name'>;
    }>;
  }> {
    const date = opts?.date && /^\d{4}-\d{2}-\d{2}$/.test(opts.date)
      ? opts.date
      : turkishToday();
    const isToday = isTodayInTurkey(date);

    const summary = await this.adapter.getFullActivitySummary(isToday ? undefined : date);
    const uuids = summary.results.map((r) => r.individual_uuid);
    const individuals = await this.cache.getIndividuals(uuids);

    const matches: Array<{
      activity: InnovaActivity;
      individual: Pick<InnovaIndividual, 'uuid' | 'full_name'>;
    }> = [];

    await Promise.all(
      uuids.map(async (uuid) => {
        const ind = individuals.get(uuid);
        if (!ind) return;
        try {
          const acts = isToday
            ? await this.cache.getActivities(uuid)
            : await this.cache.getActivitiesForDate(uuid, date);
          for (const act of acts) {
            if (act.is_matched_manually) {
              matches.push({
                activity: act,
                individual: { uuid: ind.uuid, full_name: ind.full_name },
              });
            }
          }
        } catch {
          /* tek bireyin hatasını yut */
        }
      }),
    );

    // En yeni manuel eşleşme üstte
    matches.sort((a, b) =>
      b.activity.activity_time.localeCompare(a.activity.activity_time),
    );

    return { date, isToday, matches };
  }

  /**
   * Son 7 gün vs önceki 7 gün karşılaştırması.
   * Her gün için summary endpoint'i çekilir; o günkü farklı birey sayısı +
   * UUID'ler toplanır. Hafta boyunca union'la unique birey sayısı bulunur.
   *
   * Maliyet: 14 summary çağrısı (her biri ~70ms BRY'den).
   * Cache: historical activities cache kullanılmıyor ama summary INNOVA tarafında
   * hızlı; route layer'da 1 dk Cache-Control eklenir.
   */
  async getWeeklyComparison(): Promise<{
    thisWeek: WeekStats;
    lastWeek: WeekStats;
  }> {
    const today = turkishToday();
    const lastWeekEnd = shiftDateStr(today, -7);

    const [thisWeek, lastWeek] = await Promise.all([
      this.fetchWeekStats(today, 7),
      this.fetchWeekStats(lastWeekEnd, 7),
    ]);

    return { thisWeek, lastWeek };
  }

  /**
   * Kuruma kayıtlı tüm bireyler + son N gün içinde görülen son aktivite zamanı.
   * "Yokluk takibi" için: hangi öğrenci bu hafta gelmedi?
   *
   * Adımlar:
   *  1. INNOVA list endpoint'inden tüm bireyler (~50-200 kişi)
   *  2. Son N gün summary'lerini paralelde çek (varsayılan 7 gün)
   *  3. Her UUID için en geç last_exit/first_entry zamanı → lastSeen
   *
   * Önemli: bu method tüm kayıtlı bireyleri ister; INNOVA list endpoint'i
   * yoksa veya farklı yoldaysa 502 yükselir, frontend hata gösterir.
   */
  async getAllIndividuals(opts?: { lookBackDays?: number }): Promise<{
    totalCount: number;
    lookBackDays: number;
    individuals: Array<{ individual: InnovaIndividual; lastSeen: string | null }>;
  }> {
    const days = opts?.lookBackDays ?? 7;
    const today = turkishToday();
    const dates: string[] = [];
    for (let i = 0; i < days; i++) {
      dates.push(shiftDateStr(today, -i));
    }

    // Paralelde: tüm bireyler + son N gün summary
    const [list, ...summaries] = await Promise.all([
      this.adapter.listAllIndividuals(),
      ...dates.map((date) =>
        this.adapter
          .getFullActivitySummary(isTodayInTurkey(date) ? undefined : date)
          .catch(() => ({ count: 0, results: [] as InnovaDailySummary[] })),
      ),
    ]);

    // lastSeen hesabı: union of summary.results, per-UUID maksimum zaman
    const lastSeenMap = new Map<string, string>();
    for (const s of summaries) {
      for (const r of s.results) {
        const candidate = r.last_exit || r.first_entry;
        if (!candidate) continue;
        const existing = lastSeenMap.get(r.individual_uuid);
        if (!existing || candidate > existing) {
          lastSeenMap.set(r.individual_uuid, candidate);
        }
      }
    }

    const enriched = list.map((ind) => ({
      individual: ind,
      lastSeen: lastSeenMap.get(ind.uuid) ?? null,
    }));

    return {
      totalCount: list.length,
      lookBackDays: days,
      individuals: enriched,
    };
  }

  /**
   * Aylık rapor — her birey × her gün için bir satır (denormalize).
   *
   * Sütunlar: tarih, birey, TC, tip, engel kodu, ilk giriş, son çıkış,
   *           süre (dk), ders sayısı (sadece bireyler), manuel eşleşme.
   *
   * Excel'de filtrelenebilir; MEB raporu hazırlığı için ham veri.
   * Maliyet için bkz. fetchDays.
   */
  async getMonthlyReport(month: string /* YYYY-MM */): Promise<Array<{
    date: string;
    uuid: string;
    full_name: string;
    identity_number: string;
    individual_type: number;
    disability_code: string;
    firstEntry: string | null;
    lastExit: string | null;
    durationMinutes: number | null;
    lessons: number | null;
    hasManualMatch: boolean;
  }>> {
    const [yearStr, monthStr] = month.split('-');
    const year = Number(yearStr);
    const monthNum = Number(monthStr);
    const lastDay = new Date(year, monthNum, 0).getDate();
    const today = turkishToday();

    const dates: string[] = [];
    for (let d = 1; d <= lastDay; d++) {
      const dateStr = `${yearStr}-${monthStr.padStart(2, '0')}-${d.toString().padStart(2, '0')}`;
      if (dateStr > today) break;
      dates.push(dateStr);
    }

    const perDay = await this.fetchDays(dates);

    // Tüm benzersiz UUID'leri topla → meta bilgi paralel fetch (cache'li)
    const allUuids = new Set<string>();
    for (const list of perDay.values()) {
      for (const r of list) allUuids.add(r.individual_uuid);
    }
    const individuals = await this.cache.getIndividuals([...allUuids]);

    const rows: Array<{
      date: string;
      uuid: string;
      full_name: string;
      identity_number: string;
      individual_type: number;
      disability_code: string;
      firstEntry: string | null;
      lastExit: string | null;
      durationMinutes: number | null;
      lessons: number | null;
      hasManualMatch: boolean;
    }> = [];

    for (const [date, list] of perDay) {
      for (const r of list) {
        const ind = individuals.get(r.individual_uuid);
        if (!ind) continue;

        const firstEntry = r.first_entry || null;
        // Sahte çıkış (presence.getSnapshot'taki ile aynı mantık): aynı zaman → null
        let lastExit: string | null = r.last_exit || null;
        if (lastExit && firstEntry && lastExit === firstEntry) {
          lastExit = null;
        }

        const durationMinutes = firstEntry && lastExit
          ? Math.max(0, Math.floor((new Date(lastExit).getTime() - new Date(firstEntry).getTime()) / 60000))
          : null;

        let lessons: number | null = null;
        if (ind.individual_type === 1 && firstEntry) {
          // Ders sayısı sadece bireyler için anlamlı (personel için MEB ödenek yok)
          const reference = lastExit
            ? new Date(lastExit).getTime()
            : new Date(firstEntry).getTime();
          lessons = calculateLessons(firstEntry, lastExit, reference).lessons;
        }

        rows.push({
          date,
          uuid: r.individual_uuid,
          full_name: ind.full_name,
          identity_number: ind.identity_number,
          individual_type: ind.individual_type,
          disability_code: ind.disability_code,
          firstEntry,
          lastExit,
          durationMinutes,
          lessons,
          hasManualMatch: !!r.has_manuel_match,
        });
      }
    }

    // En yeni gün üstte, gün içinde isim alfabetik
    rows.sort((a, b) =>
      b.date.localeCompare(a.date) ||
      a.full_name.localeCompare(b.full_name, 'tr'),
    );
    return rows;
  }

  /**
   * Ardışık günlerin özetleri; first_entry/last_exit o günün İLK ve SON OKUMASI
   * olarak düzeltilmiş hâlde (BKDS yöne göre seçiyor, bkz. getSnapshot).
   *
   * Maliyet: gün başına bir özet + kişi başına bir okuma sorgusu.
   * Bir kişinin okumaları alınamazsa BKDS'nin kendi saatleri kalır.
   */
  private async fetchDays(dates: string[]): Promise<Map<string, InnovaDailySummary[]>> {
    const summaries = await Promise.all(
      dates.map((date) =>
        this.adapter
          .getFullActivitySummary(isTodayInTurkey(date) ? undefined : date)
          .then((r) => r.results)
          .catch(() => [] as InnovaDailySummary[]),
      ),
    );

    const uuids = new Set(summaries.flat().map((r) => r.individual_uuid));
    const timesByDay = new Map<string, string[]>(); // "uuid:gün" → okuma saatleri
    await Promise.all(
      [...uuids].map(async (uuid) => {
        const acts = await this.adapter
          .getIndividualActivitiesBetween(uuid, dates[0], dates[dates.length - 1])
          .catch(() => [] as InnovaActivity[]);
        for (const { activity_time } of acts) {
          const key = `${uuid}:${turkishDay(activity_time)}`;
          timesByDay.set(key, [...(timesByDay.get(key) ?? []), activity_time]);
        }
      }),
    );

    return new Map(
      dates.map((date, i) => [
        date,
        summaries[i].map((r) => {
          const times = [
            r.first_entry,
            r.last_exit,
            ...(timesByDay.get(`${r.individual_uuid}:${date}`) ?? []),
          ].filter(Boolean).sort(byTime);
          return { ...r, first_entry: times[0], last_exit: times[times.length - 1] };
        }),
      ]),
    );
  }

  /**
   * Ay-bazlı gün-özeti cache'i. Geçmiş ay → süresiz (veri değişmez);
   * geçerli ay → 60 sn TTL (bugün canlı değişir).
   */
  private monthSummariesCache = new Map<
    string,
    { fetchedAt: number; perDay: Map<string, InnovaDailySummary[]> }
  >();

  private async getMonthSummaries(month: string): Promise<Map<string, InnovaDailySummary[]>> {
    const today = turkishToday();
    const currentMonth = today.slice(0, 7);
    const isPast = month < currentMonth;
    const cached = this.monthSummariesCache.get(month);
    if (cached && (isPast || Date.now() - cached.fetchedAt < 60_000)) {
      return cached.perDay;
    }

    const [yearStr, monthStr] = month.split('-');
    const year = Number(yearStr);
    const monthNum = Number(monthStr);
    const lastDay = new Date(year, monthNum, 0).getDate();

    const dates: string[] = [];
    for (let d = 1; d <= lastDay; d++) {
      const dateStr = `${yearStr}-${monthStr.padStart(2, '0')}-${d.toString().padStart(2, '0')}`;
      if (dateStr > today) break; // gelecek günler çekilmez
      dates.push(dateStr);
    }

    const perDay = await this.fetchDays(dates);
    this.monthSummariesCache.set(month, { fetchedAt: Date.now(), perDay });
    return perDay;
  }

  /**
   * A görünümü: ay içindeki her gün için öğrenci sayısı + ders toplamı.
   * PII içermez (isim yok). Yalnız date <= bugün günler döner.
   */
  async getCalendarMonth(month: string): Promise<CalendarMonthPayload> {
    const perDay = await this.getMonthSummaries(month);
    const today = turkishToday();

    const allUuids = new Set<string>();
    for (const list of perDay.values()) {
      for (const r of list) allUuids.add(r.individual_uuid);
    }
    const individuals = await this.cache.getIndividuals([...allUuids]);

    const days: CalendarMonthDay[] = [];
    const sortedDates = [...perDay.keys()].sort((a, b) => a.localeCompare(b));
    for (const date of sortedDates) {
      const list = perDay.get(date) ?? [];
      let students = 0;
      let lessons = 0;
      for (const r of list) {
        const ind = individuals.get(r.individual_uuid);
        if (!ind || ind.individual_type !== 1) continue; // yalnız öğrenci
        const firstEntry = r.first_entry || null;
        if (!firstEntry) continue; // giriş zamanı yoksa gerçek devam sayılmaz
        students++;
        let lastExit: string | null = r.last_exit || null;
        if (lastExit && lastExit === firstEntry) lastExit = null;
        const reference = lastExit
          ? new Date(lastExit).getTime()
          : new Date(firstEntry).getTime();
        lessons += calculateLessons(firstEntry, lastExit, reference).lessons;
      }
      days.push({ date, students, lessons, isToday: date === today });
    }

    return { month, today, days };
  }

  /**
   * B görünümü: tek bireyin ay içinde geldiği günler + ders/süre.
   * Yalnız geldiği günler döner; gelmediği günleri frontend boş bırakır.
   * Yalnız bakılan kişinin maskeli adını taşır — TC/engel kodu yok.
   */
  async getIndividualMonth(uuid: string, month: string): Promise<IndividualMonthPayload> {
    const perDay = await this.getMonthSummaries(month);
    const ind = await this.cache.getIndividual(uuid).catch(() => null);
    const individualType = ind?.individual_type ?? 1;

    const days: IndividualMonthDay[] = [];
    const sortedDates = [...perDay.keys()].sort((a, b) => a.localeCompare(b));
    for (const date of sortedDates) {
      const r = (perDay.get(date) ?? []).find((x) => x.individual_uuid === uuid);
      if (!r) continue; // o gün gelmedi
      const firstEntry = r.first_entry || null;
      if (!firstEntry) continue;
      let lastExit: string | null = r.last_exit || null;
      if (lastExit && lastExit === firstEntry) lastExit = null;

      const durationMinutes = lastExit
        ? Math.max(0, Math.floor((new Date(lastExit).getTime() - new Date(firstEntry).getTime()) / 60000))
        : null;

      let lessons = 0;
      if (individualType === 1) {
        const reference = lastExit
          ? new Date(lastExit).getTime()
          : new Date(firstEntry).getTime();
        lessons = calculateLessons(firstEntry, lastExit, reference).lessons;
      }

      days.push({ date, lessons, firstEntry, lastExit, durationMinutes });
    }

    return {
      uuid,
      month,
      fullName: ind?.full_name ?? '—',
      individualType,
      days,
    };
  }

  private async fetchWeekStats(endDate: string, days: number): Promise<WeekStats> {
    const dates: string[] = [];
    for (let i = days - 1; i >= 0; i--) {
      dates.push(shiftDateStr(endDate, -i));
    }

    const results = await Promise.all(
      dates.map(async (date) => {
        try {
          const isToday = isTodayInTurkey(date);
          const summary = await this.adapter.getFullActivitySummary(isToday ? undefined : date);
          return { date, results: summary.results };
        } catch {
          return { date, results: [] as InnovaDailySummaryShort[] };
        }
      }),
    );

    const allUuids = new Set<string>();
    const dailyCounts: { date: string; count: number }[] = [];
    for (const r of results) {
      for (const item of r.results) {
        allUuids.add(item.individual_uuid);
      }
      dailyCounts.push({ date: r.date, count: r.results.length });
    }

    return {
      startDate: dates[0],
      endDate: dates[dates.length - 1],
      totalIndividuals: allUuids.size,
      dailyCounts,
    };
  }
}

// fetchWeekStats için minimal type (BRY summary'sinin tek bir item'ı)
interface InnovaDailySummaryShort {
  individual_uuid: string;
}
