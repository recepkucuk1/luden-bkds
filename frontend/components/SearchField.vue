<script setup lang="ts">
defineProps<{ placeholder: string }>();
const model = defineModel<string>({ required: true });
const input = ref<HTMLInputElement | null>(null);
defineExpose({ focus: () => input.value?.focus() });
</script>

<template>
  <div class="relative">
    <Icon name="search" :size="19" class="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
    <input
      ref="input"
      v-model="model"
      type="search"
      autocomplete="off"
      :placeholder="placeholder"
      :aria-label="placeholder"
      class="field pl-11 pr-11 text-ellipsis"
    />
    <button
      v-if="model"
      type="button"
      class="absolute right-0.5 top-1/2 -translate-y-1/2 icon-btn"
      aria-label="Aramayı temizle"
      @click="model = ''; input?.focus()"
    >
      <Icon name="x" :size="18" />
    </button>
  </div>
</template>
