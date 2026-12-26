<script setup lang="ts">
/** Windows'ta telefon ya da televizyon bağlanamazsa: güvenlik duvarı izni. */
withDefaults(defineProps<{ device?: string }>(), { device: 'Telefon' });
</script>

<template>
  <StatusStrip tone="warn" icon="shield" title="Windows Güvenlik Duvarı">
    {{ device }} bağlanamıyorsa güvenlik duvarı engelliyor olabilir. Başlat →
    <strong>Windows Defender Güvenlik Duvarı</strong> → "Bir uygulamaya izin ver" → listede
    <strong>brytakip-backend</strong>'i bul, <strong>Özel</strong> ve <strong>Genel</strong> kutularını işaretle.
  </StatusStrip>
</template>
