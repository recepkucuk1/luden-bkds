<script setup lang="ts">
/**
 * Son 7 gün vs önceki 7 gün karşılaştırması.
 *
 * Backend her hafta için 7 günlük summary çekip union'la farklı birey sayısı
 * hesaplar. İki hafta gün gün yan yana çizilir (ikisi de aynı haftanın günüyle başlar).
 *
 * Selected date'ten bağımsız — her zaman "şu an"ın son 7 günü baz alınır.
 */
const { backendUrl, authHeaders } = useBkds();

interface WeekStats {
  startDate: string;
  endDate: string;
  totalIndividuals: number;
  dailyCounts: { date: string; count: number }[];
}

interface ComparisonResponse {
  thisWeek: WeekStats;
  lastWeek: WeekStats;
}

const { data, pending } = useFetch<ComparisonResponse>(
  () => `${backendUrl}/api/weekly-comparison`,
  { headers: authHeaders() },
);

const trend = computed(() => {
  if (!data.value) return null;
  const tw = data.value.thisWeek.totalIndividuals;
  const lw = data.value.lastWeek.totalIndividuals;
  if (lw === 0) {
    return tw > 0 ? { pct: 100, dir: 'up' as const } : null;
  }
  const pct = Math.round(((tw - lw) / lw) * 100);
  if (pct === 0) return { pct: 0, dir: 'flat' as const };
  return { pct, dir: pct > 0 ? ('up' as const) : ('down' as const) };
});

const maxDaily = computed(() => {
  if (!data.value) return 1;
  const all = [
    ...data.value.thisWeek.dailyCounts,
    ...data.value.lastWeek.dailyCounts,
  ];
  return Math.max(...all.map((d) => d.count), 1);
});

const days = computed(() =>
  (data.value?.thisWeek.dailyCounts ?? []).map((d, i) => ({
    date: d.date,
    label: dayLabel(d.date),
    count: d.count,
    before: data.value?.lastWeek.dailyCounts[i]?.count ?? 0,
  })),
);

function dayLabel(date: string): string {
  return new Date(`${date}T12:00:00+03:00`).toLocaleDateString('tr-TR', {
    weekday: 'short',
    timeZone: 'Europe/Istanbul',
  });
}
</script>

<template>
  <section class="card">
    <div class="flex flex-wrap items-baseline justify-between gap-x-3 mb-4">
      <h2 class="section-title">Haftalık karşılaştırma</h2>
      <p
        v-if="trend"
        class="font-bold"
        :class="{ 'text-brand-ink': trend.dir === 'up', 'text-warn': trend.dir === 'down', 'text-muted': trend.dir === 'flat' }"
      >
        {{ trend.dir === 'flat' ? 'değişmedi' : `%${Math.abs(trend.pct)} ${trend.dir === 'up' ? 'artış' : 'azalış'}` }}
      </p>
    </div>

    <div v-if="pending" class="h-52 rounded-ctl bg-surface2 animate-pulse" role="status" aria-label="Yükleniyor" />
    <p v-else-if="!data" class="text-sm text-muted">Haftalık veri alınamadı.</p>
    <template v-else>
      <div class="flex gap-8 mb-5">
        <p>
          <b class="block text-3xl leading-none">{{ data.thisWeek.totalIndividuals }}</b>
          <span class="flex items-center gap-1.5 mt-1 text-sm text-muted">
            <span class="w-3 h-3 rounded-[3px] bg-brand" />Son 7 gün, kişi
          </span>
        </p>
        <p>
          <b class="block text-3xl leading-none text-muted">{{ data.lastWeek.totalIndividuals }}</b>
          <span class="flex items-center gap-1.5 mt-1 text-sm text-muted">
            <span class="w-3 h-3 rounded-[3px] bg-rest" />Önceki 7 gün, kişi
          </span>
        </p>
      </div>
      <div class="flex gap-2 desk:gap-4">
        <div v-for="d in days" :key="d.date" class="flex-1 min-w-0 text-center text-xs text-muted">
          <div class="h-32 desk:h-44 flex items-end justify-center gap-0.5" :title="`${d.label}: ${d.count} kişi, önceki hafta ${d.before}`">
            <div class="flex-1 max-w-[28px] rounded-t-md bg-rest" :style="{ height: `${Math.max(2, (d.before / maxDaily) * 100)}%` }" />
            <div class="flex-1 max-w-[28px] rounded-t-md bg-brand" :style="{ height: `${Math.max(2, (d.count / maxDaily) * 100)}%` }" />
          </div>
          <span class="block mt-1.5">{{ d.label }}</span>
        </div>
      </div>
    </template>
  </section>
</template>
