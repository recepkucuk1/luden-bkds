<script setup lang="ts">
import type { PresenceItem } from '../composables/usePersonDay';

/**
 * İki kamera aynı anda okuyunca ya da çocuk dersin ortasında kameranın önünden
 * geçince "çıktı" görünür. Buradan sayım bir sonraki kamera okumasına kadar sürdürülür.
 */
const props = defineProps<{ person: PresenceItem; isToday: boolean }>();
const { backendUrl, authHeaders, fetchSnapshot } = useBkds();

const busy = ref(false);
const failed = ref(false);

async function send(path: string, body?: object) {
  busy.value = true;
  failed.value = false;
  try {
    await $fetch(`${backendUrl}/api/individuals/${props.person.individual.uuid}/${path}`, {
      method: 'POST',
      body,
      headers: authHeaders(),
    });
  } catch {
    failed.value = true;
  }
  await fetchSnapshot();
  busy.value = false;
}
const start = () => send('keep-counting', { activityUuid: props.person.lastActivity.uuid });
const stop = () => send('keep-counting/stop');
</script>

<template>
  <div v-if="offersKeepCounting(person, isToday)">
    <p v-if="person.isContinued" class="text-sm text-muted">
      Elle sürdürülüyor.
      <button type="button" class="link min-h-[44px] px-1" :disabled="busy" @click="stop">Saymayı durdur</button>
    </p>
    <button v-else type="button" class="btn btn-quiet" :disabled="busy" @click="start">Saymaya devam et</button>
    <p v-if="failed" class="mt-1 text-sm text-danger" role="alert">Kaydedilemedi, tekrar deneyin.</p>
  </div>
</template>
