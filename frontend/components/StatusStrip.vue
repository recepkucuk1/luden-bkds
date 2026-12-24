<script setup lang="ts">
/**
 * Bütün uyarı, hata ve bilgi şeritleri. Tek görünüm: ikon, başlık, açıklama,
 * düğmeler. `to` verilirse şeridin tamamı bağlantı olur.
 */
const props = withDefaults(
  defineProps<{
    tone?: 'danger' | 'warn' | 'info';
    icon?: string;
    title?: string;
    detail?: string | null;
    to?: string;
  }>(),
  { tone: 'info' },
);

const NuxtLink = resolveComponent('NuxtLink');
const TONES = {
  danger: { box: 'bg-danger-soft', text: 'text-danger', icon: 'triangle-alert' },
  warn: { box: 'bg-warn-soft', text: 'text-warn', icon: 'triangle-alert' },
  info: { box: 'bg-brand-soft', text: 'text-brand-ink', icon: 'inbox' },
};
const look = computed(() => TONES[props.tone]);
</script>

<template>
  <component
    :is="to ? NuxtLink : 'div'"
    :to="to"
    :role="to ? undefined : tone === 'danger' ? 'alert' : 'status'"
    class="flex items-start gap-3 rounded-card px-4 py-3 text-sm"
    :class="look.box"
  >
    <Icon :name="icon ?? look.icon" :size="21" class="flex-none" :class="look.text" />
    <div class="flex-1 min-w-0">
      <p v-if="title" class="font-bold" :class="look.text">{{ title }}</p>
      <p v-if="detail">{{ detail }}</p>
      <slot />
      <div v-if="$slots.actions" class="flex flex-wrap items-center gap-2 mt-2.5" :class="look.text">
        <slot name="actions" />
      </div>
    </div>
    <!-- Tek kısa düğme: şeridi uzatmadan sağda -->
    <div v-if="$slots.side" class="flex-none self-center" :class="look.text">
      <slot name="side" />
    </div>
  </component>
</template>
