<script setup lang="ts" generic="T extends string">
/** Yan yana seçenekler; biri seçili. Sayılar geniş ekranda görünür. */
defineProps<{ options: Array<{ v: T; label: string; count?: number }>; label: string }>();
const model = defineModel<T>({ required: true });
</script>

<template>
  <div class="flex rounded-ctl bg-surface p-1" role="group" :aria-label="label">
    <button
      v-for="o in options"
      :key="o.v"
      type="button"
      :aria-pressed="model === o.v"
      class="tab relative flex-1 h-[38px] px-2 max-[379px]:px-1 desk:px-4 rounded-[11px] text-sm max-[379px]:text-xs whitespace-nowrap transition-colors duration-150"
      :class="model === o.v
        ? 'bg-canvas dark:bg-surface2 text-ink font-semibold shadow-tab'
        : 'text-muted hover:text-ink'"
      @click="model = o.v"
    >
      {{ o.label }}
      <span v-if="o.count !== undefined" class="hidden desk:inline font-normal text-muted">{{ o.count }}</span>
    </button>
  </div>
</template>

<style scoped>
/* Dokunma alanı görünen düğmeden yüksek: 46 px */
.tab::before {
  content: '';
  position: absolute;
  inset: -4px 0;
}
</style>
