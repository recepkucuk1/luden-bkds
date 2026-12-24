<script setup lang="ts">
import type { CalendarMonthPayload, CalendarMonthDay } from '~/composables/useCalendar';

const { fetchMonth, humanizeError } = useCalendar();
const NuxtLink = resolveComponent('NuxtLink');

const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
const [ty, tm] = todayStr.split('-').map(Number);
const year = ref(ty);
const month = ref(tm);

const data = ref<CalendarMonthPayload | null>(null);
const pending = ref(false);
const error = ref<string | null>(null);

const dayMap = computed(() => {
  const m = new Map<string, CalendarMonthDay>();
  data.value?.days.forEach((d) => m.set(d.date, d));
  return m;
});
const maxStudents = computed(() =>
  Math.max(1, ...(data.value?.days.map((d) => d.students) ?? [0])),
);

async function load() {
  pending.value = true;
  error.value = null;
  try {
    data.value = await fetchMonth(monthKey(year.value, month.value));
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

onMounted(load);
</script>

<template>
  <main>
    <PageHeader title="Seans takvimi" subtitle="Bir güne dokunun, o günün çizelgesi açılsın" />

    <div class="page-x">
      <StatusStrip v-if="error" tone="danger" title="Takvim yüklenemedi" :detail="error" class="mb-4">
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
        <template #cell="{ cell, isToday, isFuture }">
          <component
            :is="isFuture ? 'div' : NuxtLink"
            :to="isFuture ? undefined : `/takvim/${cell.date}`"
            class="aspect-square desk:aspect-auto desk:h-[88px] rounded-xl flex flex-col items-center justify-center select-none"
            :class="[
              isFuture
                ? 'text-muted opacity-50'
                : heatClasses(heatLevel(dayMap.get(cell.date)?.students ?? 0, maxStudents)),
              isToday ? 'outline outline-[2.5px] outline-offset-2 outline-brand' : '',
            ]"
            :aria-label="isFuture ? undefined : `${formatDayTr(cell.date)}, ${dayMap.get(cell.date)?.students ?? 0} öğrenci`"
          >
            <span class="text-xs leading-none">{{ cell.day }}</span>
            <span v-if="!isFuture && dayMap.get(cell.date)?.students" class="text-lg desk:text-2xl font-bold leading-tight">
              {{ dayMap.get(cell.date).students }}
            </span>
          </component>
        </template>
      </MonthGrid>

      <div class="mt-4 flex items-center gap-1.5 text-sm text-muted" aria-hidden="true">
        <span>az</span>
        <span class="w-6 h-3.5 rounded bg-heat-1" />
        <span class="w-6 h-3.5 rounded bg-heat-2" />
        <span class="w-6 h-3.5 rounded bg-heat-3" />
        <span class="w-6 h-3.5 rounded bg-heat-4" />
        <span>çok</span>
        <span class="ml-auto">günde öğrenci</span>
      </div>
    </div>
  </main>
</template>
