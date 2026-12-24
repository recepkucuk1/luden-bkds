<script setup lang="ts">
/**
 * Saatlik aktivite dağılımı.
 * Özel eğitim merkezlerinin tipik açık saatleri 08-19 arası, o aralığı
 * gösteririz. Dışındaki saatlerde aktivite olursa "Tümü" toggle ile
 * tüm 24 saati de açabiliriz (şimdilik sabit 08-19, ihtiyaç doğrularsa
 * genişletiriz).
 *
 * Veriyi backend snapshot'tan alır (hourlyDistribution: number[24]).
 * Bugün için canlı, geçmiş gün için statik.
 */
const { snapshot, error } = useBkds();

const FIRST_HOUR = 8;
const LAST_HOUR = 19; // 19 dahil → 12 bar

const data = computed(() => snapshot.value?.hourlyDistribution ?? new Array(24).fill(0));

const bars = computed(() =>
  data.value.slice(FIRST_HOUR, LAST_HOUR + 1).map((count, i) => ({
    hour: FIRST_HOUR + i,
    count,
  })),
);

const maxVal = computed(() => Math.max(...bars.value.map((b) => b.count), 1));
const totalInRange = computed(() => bars.value.reduce((s, b) => s + b.count, 0));

const peakBar = computed(() => {
  if (totalInRange.value === 0) return null;
  return bars.value.reduce((best, cur) => (cur.count > best.count ? cur : best));
});

// Şu anki TR saati — yalnızca bugüne bakarken vurgulanır
const currentTrHour = computed(() => {
  if (!snapshot.value?.isToday) return null;
  const hourStr = new Date().toLocaleString('en-CA', {
    hour: '2-digit',
    hour12: false,
    timeZone: 'Europe/Istanbul',
  });
  return parseInt(hourStr, 10);
});

function pad(n: number): string {
  return n.toString().padStart(2, '0');
}
</script>

<template>
  <section class="card">
    <div class="flex flex-wrap items-baseline justify-between gap-x-3 mb-4">
      <h2 class="section-title">Saatlik yoğunluk</h2>
      <p class="text-sm text-muted">
        <template v-if="peakBar">En yoğun {{ pad(peakBar.hour) }}:00, {{ peakBar.count }} hareket</template>
        <template v-else-if="snapshot">veri yok</template>
        <template v-else>{{ error ? 'veri alınamadı' : 'yükleniyor' }}</template>
      </p>
    </div>
    <div class="flex gap-1 desk:gap-2">
      <div
        v-for="b in bars"
        :key="b.hour"
        class="flex-1 min-w-0 text-center text-xs text-muted"
        :title="`${pad(b.hour)}:00, ${b.count} hareket`"
      >
        <div class="h-40 desk:h-56 flex flex-col justify-end">
          <span v-if="b.count > 0" class="text-ink">{{ b.count }}</span>
          <div
            class="rounded-t-md"
            :class="b.count > 0 ? 'bg-brand' : 'bg-surface2'"
            :style="{ height: `${Math.max(2, (b.count / maxVal) * 86)}%` }"
          />
        </div>
        <span
          class="inline-block mt-1.5 px-1 rounded-md"
          :class="currentTrHour === b.hour ? 'bg-now text-canvas font-bold' : ''"
        >{{ pad(b.hour) }}</span>
      </div>
    </div>
  </section>
</template>
