import { formatDuration, lessonsFromMinutes } from './useLessons';
import type { Snapshot } from './useBkds';

export type PresenceItem = Snapshot['presence'][number];

export interface DayActivity {
  uuid: string;
  activity_type: 'entry' | 'exit';
  activity_time: string;
  is_matched_manually: boolean;
  manual_match_similarity_score: number | null;
  roi_url: string;
}

export interface PersonDayProps {
  person: PresenceItem;
  /** Gösterilen gün (YYYY-MM-DD, TR günü). */
  date: string;
  isToday: boolean;
}

/**
 * Bir kişinin gününü ekranda anlatan değerler (liste satırı ve sağ panel ortak).
 *   - Çıkış yapmışsa süre son okumada durur.
 *   - Bugün içerideyse "şu an"a göre canlı işler.
 *   - Geçmiş günde tek okuma: süre 0, "şu an" o güne ait değil.
 */
export const usePersonDay = (props: PersonDayProps) => {
  const { toTime } = useFormatters();
  // useLiveData her dakika ilerletiyor
  const now = useState<number>('app-now', () => Date.now());

  const isStudent = computed(() => props.person.individual.individual_type === 1);
  const inside = computed(() => props.isToday && !!props.person.firstEntry && !props.person.lastExit);
  const minutes = computed(() => stayMinutes(props.person, props.isToday ? now.value : null));

  // Ders yalnız öğrenciye hesaplanır
  const lesson = computed(() =>
    isStudent.value && props.person.firstEntry
      ? lessonsFromMinutes(minutes.value, { isOngoing: inside.value })
      : null,
  );
  /** Cetvelin altına: derslerin dolacağı saatler. Yalnız içerideki öğrencide; çıkmış olana gerekmez. */
  const lessonClock = computed(() =>
    inside.value && lesson.value ? lessonTimes(props.person.firstEntry!).map(toTime) : null,
  );
  const soon = computed(() => isSoon(lesson.value?.minutesToNextLesson ?? null, inside.value));

  /** "09:12 – 11:40" / "09:12" / "3 hareket" */
  const times = computed(() => {
    const { firstEntry, lastExit, todayActivityCount } = props.person;
    if (!firstEntry) return `${todayActivityCount} hareket`;
    return lastExit ? `${toTime(firstEntry)} – ${toTime(lastExit)}` : toTime(firstEntry);
  });
  const duration = computed(() => formatDuration(minutes.value));
  const singleReading = computed(
    () => !props.isToday && !!props.person.firstEntry && !props.person.lastExit,
  );

  /** Sonraki derse ne kaldığı; personelde "personel". */
  const next = computed(() => {
    if (!isStudent.value) return 'personel';
    if (!lesson.value) return '';
    const { lessons, minutesToNextLesson: left } = lesson.value;
    if (left === null) return 'tamam';
    return inside.value ? `${left} dk sonra ${lessons + 1}. ders` : `${lessons + 1}. derse ${left} dk`;
  });

  return { inside, minutes, lesson, lessonClock, soon, times, duration, singleReading, next };
};

/**
 * Kişinin o günkü hareketleri. Okuması değişince (yeni ya da sonradan eklenen
 * okuma) bölüm açıksa kendiliğinden, kapalıysa açılınca yenilenir.
 */
export const useDayActivities = (props: PersonDayProps, isOpen: () => boolean) => {
  const { backendUrl, authHeaders } = useBkds();
  return useFreshList<DayActivity>({
    isOpen,
    version: () => `${props.person.todayActivityCount}:${props.person.lastActivity.uuid}`,
    fetchItems: async () => {
      const data = await $fetch<{ activities: DayActivity[] }>(
        `${backendUrl}/api/individuals/${props.person.individual.uuid}/activities?date=${props.date}`,
        { headers: authHeaders() },
      );
      return [...data.activities].sort((a, b) => b.activity_time.localeCompare(a.activity_time));
    },
  });
};
