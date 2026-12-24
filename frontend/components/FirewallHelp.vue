<script setup lang="ts">
/** Windows'ta telefon bağlanamazsa: güvenlik duvarı izni. */
</script>

<template>
  <StatusStrip tone="warn" icon="shield" title="Windows Güvenlik Duvarı">
    Telefon bağlanamıyorsa güvenlik duvarı engelliyor olabilir. Başlat →
    <strong>Windows Defender Güvenlik Duvarı</strong> → "Bir uygulamaya izin ver" → listede
    <strong>brytakip-backend</strong>'i bul, <strong>Özel</strong> ve <strong>Genel</strong> kutularını işaretle.
  </StatusStrip>
</template>
