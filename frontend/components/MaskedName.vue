<script setup lang="ts">
/**
 * Maskeli isim: yıldızlar küçük noktalara iner, sayıları aynı kalır. Yer dar
 * olunca noktalar kısalır; baş ve son harfler (kişiyi ayırt eden kısım) hep görünür.
 */
const props = defineProps<{ name: string }>();
const parts = computed(() => maskedParts(props.name));
</script>

<template>
  <span class="inline-flex max-w-full items-baseline align-bottom whitespace-pre" :title="name">
    <template v-for="(p, i) in parts" :key="i">
      <span
        v-if="p.hidden"
        class="min-w-0 self-center overflow-hidden mx-[0.14em] text-[0.42em] leading-none tracking-[0.04em] opacity-45"
        aria-hidden="true"
      >{{ '●'.repeat(p.hidden) }}</span>
      <span v-else class="flex-none">{{ p.text }}</span>
    </template>
  </span>
</template>
