<script setup lang="ts">
/**
 * İki adımlı düğme: ilk basışta soruyu gösterir, ikincide işi yapar.
 *
 * Tarayıcının confirm() kutusu kullanılmaz: Mac'teki uygulama penceresi onu
 * göstermez ve cevabı hep "hayır" sayar, düğme hiçbir şey yapmaz.
 */
defineProps<{ question: string; confirmLabel: string; disabled?: boolean }>();
const emit = defineEmits<{ confirm: [] }>();

const asking = ref(false);
const cancelButton = ref<HTMLButtonElement | null>(null);

async function ask() {
  asking.value = true;
  await nextTick();
  cancelButton.value?.focus();
}

function confirmed() {
  asking.value = false;
  emit('confirm');
}
</script>

<template>
  <button v-if="!asking" type="button" class="btn btn-danger" :disabled="disabled" @click="ask"><slot /></button>
  <div v-else role="group" :aria-label="question" class="w-full rounded-card bg-danger-soft px-4 py-3 text-sm">
    <p>{{ question }}</p>
    <div class="flex flex-wrap gap-2 mt-2.5">
      <button ref="cancelButton" type="button" class="btn btn-quiet" @click="asking = false">Vazgeç</button>
      <button type="button" class="btn btn-outline text-danger" @click="confirmed">{{ confirmLabel }}</button>
    </div>
  </div>
</template>
