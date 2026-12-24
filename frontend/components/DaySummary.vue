<script setup lang="ts">
/** Günün üst sayıları. "İçeride" yalnız bugün anlamlı. */
const { snapshot } = useBkds();
const now = useState<number>('app-now', () => Date.now());
const totals = computed(() => (snapshot.value ? daySummary(snapshot.value, now.value) : null));
</script>

<template>
  <section class="flex items-end gap-6 desk:gap-9 pt-2 pb-4 desk:pb-5" aria-label="Günün özeti">
    <p v-if="!snapshot || snapshot.isToday">
      <b class="block text-[52px] leading-none tracking-tight text-brand">{{ totals?.inside ?? '–' }}</b>
      <span class="text-sm text-muted">içeride</span>
    </p>
    <p>
      <b class="block text-3xl leading-none tracking-tight">{{ snapshot?.todayCount ?? '–' }}</b>
      <span class="text-sm text-muted">geldi</span>
    </p>
    <p>
      <b class="block text-3xl leading-none tracking-tight">{{ totals?.lessons ?? '–' }}</b>
      <span class="text-sm text-muted">ders</span>
    </p>
    <NuxtLink
      to="/manuel"
      class="ml-auto flex items-center gap-1.5 h-11 pl-3.5 pr-1.5 rounded-ctl bg-surface hover:bg-surface2 text-sm"
      aria-label="Manuel eşleşmeleri göster"
    >
      <b class="text-base">{{ snapshot?.manualMatchToday ?? '–' }}</b>
      <span class="text-muted">manuel</span>
      <Icon name="chevron-right" :size="18" class="text-muted" />
    </NuxtLink>
  </section>
</template>
