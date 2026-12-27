<script setup lang="ts">
/**
 * Tam ekran engel: abonelik ya da lisans geçersizken BKDS verisi gösterilmez.
 * Ne zaman çıkacağına layouts/default.vue karar verir. Telefonda metin
 * bilgisayardan gelir; orada yapılacak bir şey olmadığı için düğme de yok.
 */
const auth = useAuth();
const license = useLicense();
const { licenseMessage } = useBkds();
const isPhone = !auth.isLocalhost();
const phones = computed(() => phonesNotice(license.phones.value));

const reason = computed(() => {
  if (license.isWrongMachine.value)
    return 'Lisansınız başka bir cihaza bağlı. Bu cihazda kullanmak için aboneliğinizi yönetin veya destek alın.';
  if (license.isRevoked.value)
    return 'Lisansınız iptal edilmiş. Aboneliğinizi yenilemek için brytakip.com adresinden ödeme yapın.';
  if (license.isSubscriptionInvalid.value || license.subStatus.value === 'EXPIRED' || license.subStatus.value === 'PAST_DUE')
    return 'Aboneliğiniz aktif değil. Yenilemek için brytakip.com adresinden ödeme yapın.';
  if (license.isExpired.value) return 'Lisans süreniz dolmuş. Yenilemek için brytakip.com.';
  return 'Lisansınız geçersiz görünüyor. Detay için brytakip.com / WhatsApp.';
});
</script>

<template>
  <div
    class="fixed inset-0 z-50 bg-canvas overflow-y-auto"
    role="alertdialog"
    aria-modal="true"
    aria-labelledby="license-block-title"
  >
    <div class="min-h-full max-w-[400px] mx-auto px-5 py-10 flex flex-col justify-center">
      <span class="w-14 h-14 rounded-card bg-danger-soft text-danger grid place-items-center mb-5">
        <Icon name="ban" :size="28" />
      </span>
      <h2 id="license-block-title" class="text-2xl font-bold mb-2">
        {{ isPhone ? 'Telefonlar şu an kapalı' : 'Uygulama kullanılamaz' }}
      </h2>
      <p class="text-muted">{{ isPhone ? licenseMessage : reason }}</p>
      <p v-if="phones && !isPhone" class="text-muted mt-3">{{ phones }}</p>
      <div v-if="!isPhone" class="space-y-2 mt-6">
        <button type="button" class="btn btn-primary w-full" @click="license.openCheckoutPage()">
          Aboneliği yönet<Icon name="arrow-up-right" :size="17" />
        </button>
        <NuxtLink to="/settings" class="btn btn-quiet w-full">Ayarlar'da lisansı yenile</NuxtLink>
        <button type="button" :disabled="license.verifying.value" class="btn w-full text-muted" @click="license.reverify(true)">
          {{ license.verifying.value ? 'Kontrol ediliyor...' : 'Tekrar dene' }}
        </button>
      </div>
      <p v-if="!isPhone" class="text-sm text-muted mt-6 text-center">
        Sorun varsa: <a href="mailto:info@brytakip.com" class="link">info@brytakip.com</a>
      </p>
    </div>
  </div>
</template>
