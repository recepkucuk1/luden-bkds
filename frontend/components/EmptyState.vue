<script setup lang="ts">
withDefaults(defineProps<{ icon?: string; title: string; detail?: string }>(), { icon: 'inbox' });
</script>

<template>
  <div class="card flex flex-col items-center text-center px-6 py-10">
    <Icon :name="icon" :size="30" class="text-muted mb-3" />
    <p class="font-semibold">{{ title }}</p>
    <p v-if="detail" class="text-sm text-muted mt-1 max-w-[44ch]">{{ detail }}</p>
  </div>
</template>
