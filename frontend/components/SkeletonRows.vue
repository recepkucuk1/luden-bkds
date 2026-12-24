<script setup lang="ts">
defineProps<{ rows: number }>();
</script>

<template>
  <div class="space-y-2" role="status" aria-label="Yükleniyor">
    <div v-for="i in rows" :key="i" class="h-14 rounded-ctl bg-surface animate-pulse" />
  </div>
</template>
