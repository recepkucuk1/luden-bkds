<script setup lang="ts">
/**
 * İstatistik sayfası — analitik görseller burada toplanır.
 *
 * Anasayfa "anlık durum"a odaklı; bu sayfa "şu anki kurumun trendi"ne.
 */
const { selectedDate } = useBkds();

const isViewingToday = computed(() => selectedDate.value === null);
</script>

<template>
  <main>
    <PageHeader title="İstatistikler" :subtitle="isViewingToday ? 'Bugün' : 'Geçmiş gün'" />
    <div class="page-x space-y-4">
      <!-- Saatlik dağılım seçili günün, haftalık karşılaştırma her zaman bugünden geriye -->
      <StatusStrip v-if="!isViewingToday" tone="warn" icon="clock">
        Saatlik dağılım ana ekranda seçili güne (geçmiş) göredir. Haftalık karşılaştırma her zaman bugünden geriye gider.
      </StatusStrip>
      <div class="space-y-4 wide:space-y-0 wide:grid wide:grid-cols-2 wide:gap-4">
        <HourlyDistribution />
        <WeeklyComparison />
      </div>
    </div>
  </main>
</template>
