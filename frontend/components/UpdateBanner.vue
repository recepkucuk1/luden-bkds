<script setup lang="ts">
const { updateAvailable, status, errorMsg, isInTauri, installNow } = useUpdater();

const dismissed = ref(false);

const onInstall = () => {
  installNow();
};

const onDismiss = () => {
  dismissed.value = true;
};

const visible = computed(() => {
  if (!isInTauri()) return false;
  if (dismissed.value && status.value === 'idle') return false;
  return !!updateAvailable.value || status.value === 'downloading' || status.value === 'error';
});
</script>

<template>
  <StatusStrip
    v-if="visible && status === 'downloading'"
    icon="download"
    title="İndiriliyor..."
  />
  <StatusStrip
    v-else-if="visible && status === 'error'"
    tone="danger"
    title="Güncelleme başarısız"
    :detail="errorMsg"
  />
  <StatusStrip
    v-else-if="visible && updateAvailable"
    icon="download"
    :title="`Yeni sürüm: ${updateAvailable.version}`"
  >
    <p v-if="updateAvailable.notes" class="line-clamp-2">{{ updateAvailable.notes }}</p>
    <template v-if="status === 'idle'" #actions>
      <button type="button" class="btn btn-primary" @click="onInstall">Şimdi güncelle</button>
      <button type="button" class="btn" @click="onDismiss">Sonra</button>
    </template>
  </StatusStrip>
</template>
