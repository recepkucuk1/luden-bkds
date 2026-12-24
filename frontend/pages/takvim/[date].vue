<script setup lang="ts">
import { lessonsFromMinutes } from '~/composables/useLessons';
import type { Snapshot } from '~/composables/useBkds';
import type { SessionInput } from '~/utils/calendar';

const route = useRoute();
const { backendUrl, authHeaders } = useBkds();

const date = computed(() => String(route.params.date ?? ''));
const valid = computed(() => /^\d{4}-\d{2}-\d{2}$/.test(date.value));
const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
const isToday = computed(() => date.value === todayStr);

const snap = ref<Snapshot | null>(null);
const pending = ref(false);
const error = ref<string | null>(null);

async function load() {
  if (!valid.value) {
    error.value = 'Geçersiz tarih';
    return;
  }
  pending.value = true;
  error.value = null;
  try {
    snap.value = await $fetch<Snapshot>(`${backendUrl}/api/snapshot?date=${date.value}`, {
      headers: authHeaders(),
    });
  } catch (e: any) {
    const status = e?.response?.status ?? e?.statusCode;
    error.value =
      status === 502
        ? (e?.data?.error ?? 'BRY sunucusuna ulaşılamıyor.')
        : (e?.data?.error ?? e?.message ?? 'Gün yüklenemedi');
  } finally {
    pending.value = false;
  }
}

const sessions = computed<SessionInput[]>(() => {
  const list = snap.value?.presence ?? [];
  return list
    .filter((p) => p.firstEntry)
    .map((p) => {
      const ongoing = !p.lastExit && isToday.value;
      const endIso = p.lastExit
        ? p.lastActivity.activity_time
        : isToday.value
          ? new Date().toISOString()
          : p.lastActivity.activity_time;
      const startMin = isoToTrMinutes(p.firstEntry!);
      const endMin = Math.max(startMin + 5, isoToTrMinutes(endIso));
      const lessons = p.individual.individual_type === 1
        ? lessonsFromMinutes(Math.max(0, endMin - startMin)).lessons
        : 0;
      return {
        uuid: p.individual.uuid,
        name: p.individual.full_name,
        type: p.individual.individual_type,
        startMin,
        endMin,
        ongoing,
        single: !p.lastExit && !isToday.value,
        lessons,
      };
    });
});

const studentCount = computed(() => sessions.value.filter((s) => s.type === 1).length);
const lessonTotal = computed(() => sessions.value.reduce((sum, s) => sum + s.lessons, 0));
const staffCount = computed(() => sessions.value.filter((s) => s.type === 2).length);

type DayFilter = 'all' | 'student' | 'staff';
const filter = ref<DayFilter>('all');
const visibleSessions = computed(() => {
  if (filter.value === 'student') return sessions.value.filter((s) => s.type === 1);
  if (filter.value === 'staff') return sessions.value.filter((s) => s.type === 2);
  return sessions.value;
});

const FILTERS = computed(() => [
  { v: 'all' as const, label: 'Hepsi', count: sessions.value.length },
  { v: 'student' as const, label: 'Birey', count: studentCount.value },
  { v: 'staff' as const, label: 'Personel', count: staffCount.value },
]);

const summary = computed(() => {
  if (!snap.value) return ' ';
  const students = `${studentCount.value} öğrenci, ${lessonTotal.value} ders`;
  const staff = `${staffCount.value} personel`;
  if (filter.value === 'student') return students;
  if (filter.value === 'staff') return staff;
  return `${students}, ${staff}`;
});

// "Şu an" çizgisi, içeridekilerin süresiyle aynı ana ait: verinin geldiği an
const nowMin = computed(() =>
  snap.value && isToday.value ? isoToTrMinutes(new Date().toISOString()) : null,
);

onMounted(load);
</script>

<template>
  <main>
    <PageHeader
      back="/takvim"
      back-label="Takvime dön"
      :title="valid ? formatDayTr(date) : 'Geçersiz tarih'"
      :subtitle="summary"
    >
      <template v-if="valid">
        <NuxtLink :to="`/takvim/${addDays(date, -1)}`" replace class="icon-btn" aria-label="Önceki gün">
          <Icon name="chevron-left" :size="24" />
        </NuxtLink>
        <NuxtLink v-if="date < todayStr" :to="`/takvim/${addDays(date, 1)}`" replace class="icon-btn -mr-2.5" aria-label="Sonraki gün">
          <Icon name="chevron-right" :size="24" />
        </NuxtLink>
        <span v-else class="icon-btn -mr-2.5 opacity-35" aria-hidden="true"><Icon name="chevron-right" :size="24" /></span>
      </template>
    </PageHeader>

    <div class="page-x">
      <SkeletonRows v-if="pending && !snap" :rows="8" />

      <StatusStrip v-else-if="error" tone="danger" title="Gün yüklenemedi" :detail="error">
        <template v-if="valid" #actions>
          <button type="button" class="btn btn-outline" @click="load">Tekrar dene</button>
        </template>
      </StatusStrip>

      <template v-else-if="snap">
        <SegmentedTabs v-model="filter" :options="FILTERS" label="Kişi türü" class="desk:w-max" />
        <DayTimeline
          :sessions="visibleSessions"
          :now-min="nowMin"
          :hourly="snap.hourlyDistribution"
          class="mt-3"
        />
      </template>
    </div>
  </main>
</template>
