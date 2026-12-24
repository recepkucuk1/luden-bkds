<script setup lang="ts">
/**
 * Tek bireyin ay devam takvimi. Geldiği günler ders rozetiyle dolu,
 * gelmediği (geçmiş hafta içi) günler kesik çizgili.
 */
import type { IndividualMonthPayload, IndividualMonthDay } from '~/composables/useCalendar';

const props = defineProps<{ uuid: string }>();
const { fetchIndividualMonth, humanizeError } = useCalendar();

const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
const [ty, tm] = todayStr.split('-').map(Number);
const year = ref(ty);
const month = ref(tm);

const data = ref<IndividualMonthPayload | null>(null);
const pending = ref(false);
const error = ref<string | null>(null);

const dayMap = computed(() => {
  const m = new Map<string, IndividualMonthDay>();
  data.value?.days.forEach((d) => m.set(d.date, d));
  return m;
});
const attendedCount = computed(() => data.value?.days.length ?? 0);
const lessonTotal = computed(() => data.value?.days.reduce((s, d) => s + d.lessons, 0) ?? 0);

async function load() {
  pending.value = true;
  error.value = null;
  try {
    data.value = await fetchIndividualMonth(props.uuid, monthKey(year.value, month.value));
  } catch (e: any) {
    error.value = humanizeError(e);
  } finally {
    pending.value = false;
  }
}

function go(delta: number) {
  const s = shiftMonth(year.value, month.value, delta);
  if (delta > 0 && isFutureMonth(s.year, s.month, todayStr)) return;
  year.value = s.year;
  month.value = s.month;
  load();
}

watch(() => props.uuid, load);
onMounted(load);
</script>

<template>
  <section>
    <div class="flex items-baseline justify-between gap-3">
      <h2 class="section-title">Devam takvimi</h2>
      <span v-if="data" class="text-sm text-muted">{{ attendedCount }} gün<template v-if="data.individualType === 1">, {{ lessonTotal }} ders</template></span>
    </div>

    <StatusStrip v-if="error" tone="danger" title="Devam takvimi yüklenemedi" :detail="error" class="my-3">
      <template #actions>
        <button type="button" class="btn btn-outline" @click="load">Tekrar dene</button>
      </template>
    </StatusStrip>

    <MonthGrid
      :year="year"
      :month="month"
      :today="todayStr"
      :class="pending && !data ? 'animate-pulse' : ''"
      @prev="go(-1)"
      @next="go(1)"
    >
      <template #cell="{ cell, isToday, isFuture, isWeekend }">
        <div
          class="aspect-square desk:aspect-auto desk:h-[68px] rounded-xl flex flex-col items-center justify-center select-none"
          :class="[
            dayMap.get(cell.date)
              ? 'bg-brand-soft text-brand-ink'
              : isFuture || isWeekend
                ? 'text-muted opacity-60'
                : 'border border-dashed border-rest text-muted',
            isToday ? 'outline outline-[2.5px] outline-offset-2 outline-brand' : '',
          ]"
        >
          <span class="text-xs leading-none">{{ cell.day }}</span>
          <span v-if="dayMap.get(cell.date)" class="text-xs font-bold leading-tight mt-1">
            {{ data?.individualType === 1 ? `${dayMap.get(cell.date).lessons} ders` : 'geldi' }}
          </span>
          <span v-else-if="!isFuture && !isWeekend" class="text-xs leading-tight mt-1" title="Gelmedi">–</span>
        </div>
      </template>
    </MonthGrid>
  </section>
</template>
