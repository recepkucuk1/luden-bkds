<script setup lang="ts">
/**
 * Ders cetveli: üç bölme 40, 90 ve 140 dakikada dolar.
 * İçerideki kişide yeşil, sonraki derse az kaldıysa dolan bölme turuncu;
 * çıkmış kişide sönük.
 */
const props = defineProps<{ minutes: number; inside: boolean; soon: boolean; size?: 'sm' | 'lg' }>();
const fills = computed(() => rulerFills(props.minutes));
const tone = (fill: number) => {
  if (!props.inside) return 'bg-rest';
  return props.soon && fill < 1 ? 'bg-warn' : 'bg-brand';
};
</script>

<template>
  <div class="grid grid-cols-[40fr_50fr_50fr] gap-[3px]" aria-hidden="true">
    <div
      v-for="(fill, i) in fills"
      :key="i"
      class="overflow-hidden rounded-sm bg-surface2 first:rounded-l-full last:rounded-r-full"
      :class="size === 'lg' ? 'h-3.5' : 'h-[7px]'"
    >
      <div class="h-full transition-[width] duration-200" :class="tone(fill)" :style="{ width: `${fill * 100}%` }" />
    </div>
  </div>
</template>
