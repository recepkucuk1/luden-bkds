<script setup lang="ts">
/**
 * Sayfa başlığı. Kaydırınca yukarıda kalır.
 * `title` yerine `#title` slot'u verilebilir; sağ taraf varsayılan slot.
 * Yüksekliği sabit (72 / 84 px): DayTimeline'ın saat ekseni hemen altına yapışır.
 */
defineProps<{ title?: string; subtitle?: string; back?: string; backLabel?: string }>();
</script>

<template>
  <header class="sticky top-0 z-20 bg-canvas">
    <!-- iPhone'da ana ekrandan açılınca saat ve pil beyaz yazılır; arkası koyu olmalı -->
    <div class="h-[env(safe-area-inset-top)] bg-brand-deep" />
    <div class="page-x flex items-center gap-1 h-[72px] pt-1 desk:h-[84px] desk:pt-3">
      <NuxtLink v-if="back" :to="back" class="icon-btn -ml-2.5" :aria-label="backLabel ?? 'Geri'">
        <Icon name="arrow-left" :size="24" />
      </NuxtLink>
      <div class="flex-1 min-w-0">
        <slot name="title">
          <h1 class="text-2xl desk:text-[28px] desk:leading-[36px] font-bold truncate">{{ title }}</h1>
          <p v-if="subtitle" class="text-sm text-muted truncate">{{ subtitle }}</p>
        </slot>
      </div>
      <slot />
    </div>
  </header>
</template>
