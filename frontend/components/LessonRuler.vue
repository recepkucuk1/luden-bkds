<script setup lang="ts">
/**
 * Ders cetveli: üç bölme 40, 90 ve 140 dakikada dolar.
 * İçerideki kişide mavi, sonraki derse az kaldıysa dolan bölme sarı;
 * çıkmış kişide sönük.
 * `clock` verilirse her bölmenin altına dersin dolduğu saat yazılır.
 */
const props = defineProps<{
  minutes: number;
  inside: boolean;
  soon: boolean;
  size?: 'sm' | 'lg';
  clock?: string[] | null;
}>();
const fills = computed(() => rulerFills(props.minutes));
const isFilling = (fill: number) => props.soon && fill > 0 && fill < 1;
const tone = (fill: number) => {
  if (!props.inside) return 'bg-rest';
  return isFilling(fill) ? 'bg-soon-fill' : 'bg-brand';
};
</script>

<template>
  <div class="ruler">
    <div class="grid grid-cols-[40fr_50fr_50fr] gap-[3px]" aria-hidden="true">
      <div
        v-for="(fill, i) in fills"
        :key="i"
        class="overflow-hidden rounded-sm first:rounded-l-full last:rounded-r-full"
        :class="[size === 'lg' ? 'h-3.5' : 'h-[7px]', isFilling(fill) ? 'bg-soon-track' : 'bg-surface2']"
      >
        <div class="h-full transition-[width] duration-200" :class="tone(fill)" :style="{ width: `${fill * 100}%` }" />
      </div>
    </div>
    <div
      v-if="clock"
      class="ruler-clock grid grid-cols-[40fr_50fr_50fr] gap-[3px] text-xs text-right tabular-nums"
      :class="size === 'lg' ? 'mt-1.5' : 'mt-0.5'"
    >
      <span v-for="(time, i) in clock" :key="i" :class="fills[i] === 1 ? 'font-semibold text-ink' : 'text-muted'">
        <span class="sr-only">{{ i + 1 }}. ders </span>{{ time }}
      </span>
    </div>
  </div>
</template>

<style scoped>
/* Geniş ekranda cetvel sütunu daralınca saatler üst üste binmesin */
.ruler {
  container-type: inline-size;
}
@container (max-width: 131px) {
  .ruler-clock {
    display: none;
  }
}
</style>
