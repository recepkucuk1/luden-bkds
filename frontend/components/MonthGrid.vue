<script setup lang="ts">
/**
 * Ay ızgarası — seans takvimi ve kişinin devam takvimi paylaşır.
 * Hücre içeriğini parent `#cell` slot'u ile verir; ay durumunu parent tutar.
 */
const props = defineProps<{
  year: number;
  month: number;
  today: string; // YYYY-MM-DD (TR)
}>();

const emit = defineEmits<{ (e: 'prev'): void; (e: 'next'): void }>();

const weekdays = weekdayLabels();
const cells = computed(() => monthMatrix(props.year, props.month));
const label = computed(() => formatMonthTr(props.year, props.month));
const nextDisabled = computed(() => {
  const n = shiftMonth(props.year, props.month, 1);
  return isFutureMonth(n.year, n.month, props.today);
});
</script>

<template>
  <div>
    <div class="flex items-center justify-between mb-2">
      <button type="button" class="icon-btn -ml-2.5" aria-label="Önceki ay" @click="emit('prev')">
        <Icon name="chevron-left" :size="24" />
      </button>
      <span class="text-lg font-bold" aria-live="polite">{{ label }}</span>
      <button type="button" :disabled="nextDisabled" class="icon-btn -mr-2.5" aria-label="Sonraki ay" @click="emit('next')">
        <Icon name="chevron-right" :size="24" />
      </button>
    </div>

    <div class="grid grid-cols-7 gap-1.5 desk:gap-2 mb-1.5">
      <div v-for="w in weekdays" :key="w" class="text-center text-xs text-muted">{{ w }}</div>
    </div>
    <div class="grid grid-cols-7 gap-1.5 desk:gap-2">
      <template v-for="(cell, i) in cells" :key="i">
        <div v-if="!cell.date" />
        <slot
          v-else
          name="cell"
          :cell="cell"
          :is-today="cell.date === today"
          :is-future="cell.date > today"
          :is-weekend="i % 7 >= 5"
        />
      </template>
    </div>
  </div>
</template>
