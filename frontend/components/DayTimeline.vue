<script setup lang="ts">
/**
 * Günün çizelgesi: her satır bir kişi, soldan sağa saat. Öğrencinin çubuğu her
 * ders eşiğinde koyulaşır; personelinki tek renk. Satıra dokun → kişi sayfası.
 */
import type { SessionInput } from '~/utils/calendar';

const props = defineProps<{
  sessions: SessionInput[];
  /** Bugünse "şu an" (gün içi dakika), geçmiş günde null. */
  nowMin: number | null;
  /** 24 eleman: o saatteki hareket sayısı. */
  hourly: number[];
}>();

const rows = computed(() =>
  [...props.sessions].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin),
);
// Çok kısa kalış da görünsün: çubuk en az 5 dakikalık yer kaplar (yazılan saat gerçek)
const drawEnd = (s: SessionInput) => Math.max(s.endMin, s.startMin + 5);
const range = computed(() =>
  axisRange(props.sessions.map((s) => ({ startMin: s.startMin, endMin: drawEnd(s) }))),
);
const hourCount = computed(() => range.value.endHour - range.value.startHour);
const pct = (min: number) => ((min - range.value.startHour * 60) / (hourCount.value * 60)) * 100;

const fewTicks = computed(() => axisTicks(range.value.startHour, range.value.endHour, 6));
const manyTicks = computed(() => axisTicks(range.value.startHour, range.value.endHour, 14));
const isNowVisible = computed(
  () => props.nowMin !== null && pct(props.nowMin) >= 0 && pct(props.nowMin) <= 100,
);
// "Şu an" etiketinin altında kalan saat yazılmaz
const isTickHidden = (hour: number, gapMin: number) =>
  isNowVisible.value && Math.abs(hour * 60 - props.nowMin!) < gapMin;

const density = computed(() => {
  const hours = props.hourly.slice(range.value.startHour, range.value.endHour);
  const max = Math.max(1, ...hours);
  return hours.map((count, i) => ({ hour: range.value.startHour + i, count, height: (count / max) * 100 }));
});

const LEVELS = ['bg-lesson-0', 'bg-lesson-1', 'bg-lesson-2', 'bg-lesson-3'];
const LEGEND = [
  { color: LEVELS[0], label: '40 dk altı' },
  { color: LEVELS[1], label: '1 ders' },
  { color: LEVELS[2], label: '2 ders' },
  { color: LEVELS[3], label: '3 ders' },
  { color: 'bg-staff', label: 'Personel' },
];

function bars(s: SessionInput) {
  if (s.type !== 1) return [{ start: s.startMin, end: drawEnd(s), color: 'bg-staff' }];
  return lessonSpans(s.startMin, drawEnd(s)).map((p) => ({ start: p.start, end: p.end, color: LEVELS[p.level] }));
}

const hhmm = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const times = (s: SessionInput) => {
  if (s.single) return `${hhmm(s.startMin)}, tek okuma`;
  return s.ongoing ? `${hhmm(s.startMin)}, sürüyor` : `${hhmm(s.startMin)} – ${hhmm(s.endMin)}`;
};
</script>

<template>
  <EmptyState v-if="sessions.length === 0" title="Bu gün hareket kaydı yok" />

  <div v-else>
    <ul class="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
      <li v-for="l in LEGEND" :key="l.label" class="flex items-center gap-1.5">
        <span class="w-4 h-3 rounded-[3px]" :class="l.color" />{{ l.label }}
      </li>
    </ul>

    <!-- Saat ekseni: kaydırınca başlığın altında kalır -->
    <div
      class="timeline-row sticky top-[calc(72px+env(safe-area-inset-top))] desk:top-[84px] z-10 bg-canvas border-b border-line pt-2"
      aria-hidden="true"
    >
      <span class="hidden desk:block col-span-2 self-end pb-1.5 text-xs text-muted">Saatlik hareket</span>
      <div>
        <div class="hidden desk:flex items-end h-9">
          <span v-for="d in density" :key="d.hour" class="flex-1 h-full px-px flex items-end" :title="`${hhmm(d.hour * 60)}: ${d.count} hareket`">
            <span class="w-full rounded-t-[3px] bg-rest" :style="{ height: `${d.height}%` }" />
          </span>
        </div>
        <div v-for="(ticks, i) in [fewTicks, manyTicks]" :key="i" class="relative h-7" :class="i === 0 ? 'wide:hidden' : 'hidden wide:block'">
          <span
            v-for="(h, n) in ticks"
            :key="h"
            v-show="!isTickHidden(h, i === 0 ? 60 : 40)"
            class="absolute top-1 text-xs text-muted"
            :class="n === 0 ? '' : n === ticks.length - 1 ? '-translate-x-full' : '-translate-x-1/2'"
            :style="{ left: `${pct(h * 60)}%` }"
          >{{ String(h).padStart(2, '0') }}</span>
          <span
            v-if="isNowVisible"
            class="absolute top-0.5 px-1.5 rounded-md bg-now text-canvas text-xs font-bold -translate-x-1/2"
            :style="{ left: `clamp(20px, ${pct(nowMin!)}%, calc(100% - 20px))` }"
          >{{ hhmm(nowMin!) }}</span>
        </div>
      </div>
    </div>

    <NuxtLink
      v-for="s in rows"
      :key="s.uuid"
      :to="`/individual/${s.uuid}`"
      class="timeline-row items-center py-2.5 desk:py-0 desk:h-9 border-b border-line hover:bg-surface"
    >
      <div class="flex items-baseline gap-2 min-w-0 desk:contents">
        <span class="font-semibold truncate"><MaskedName :name="s.name" /></span>
        <span class="text-sm text-muted whitespace-nowrap">{{ times(s) }}</span>
        <span class="ml-auto text-sm whitespace-nowrap desk:order-last desk:ml-0 desk:text-right" :class="s.type === 1 && s.lessons ? 'font-bold' : 'text-muted'">
          {{ s.type === 1 ? `${s.lessons} ders` : 'personel' }}
        </span>
      </div>

      <div
        class="relative h-3.5 desk:h-[22px] mt-2 desk:mt-0 timeline-track"
        :style="{ '--hours': hourCount }"
        aria-hidden="true"
      >
        <span
          v-if="s.single"
          class="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-muted"
          :style="{ left: `${pct(s.startMin)}%` }"
        />
        <template v-else>
          <span
            v-for="b in bars(s)"
            :key="b.start"
            class="timeline-bar absolute inset-y-0"
            :class="b.color"
            :style="{ left: `${pct(b.start)}%`, width: `${pct(b.end) - pct(b.start)}%` }"
          />
        </template>
        <span
          v-if="isNowVisible"
          class="absolute -inset-y-1 desk:-inset-y-[7px] w-0.5 -ml-px bg-now"
          :style="{ left: `${pct(nowMin!)}%` }"
        />
      </div>
    </NuxtLink>
  </div>
</template>

<style scoped>
.timeline-row {
  display: block;
}
@media (min-width: 900px) {
  .timeline-row {
    display: grid;
    grid-template-columns: 150px 128px minmax(0, 1fr) 72px;
    column-gap: 12px;
  }
}
/* Her saat başında ince çizgi */
.timeline-track {
  background: repeating-linear-gradient(
    90deg,
    rgb(var(--c-line)) 0 1px,
    transparent 1px calc(100% / var(--hours))
  );
}
.timeline-bar:first-child {
  border-top-left-radius: 4px;
  border-bottom-left-radius: 4px;
}
</style>
