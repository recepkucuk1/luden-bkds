<script setup lang="ts">
// PWA yükleme yönlendirme bottom-sheet'i.
// - iOS Safari'de adım adım "Paylaş → Ana Ekrana Ekle" rehberi
// - Android Chrome'da native beforeinstallprompt'u tetikleyen buton
//
// Görünme koşulu (useInstallPrompt.shouldShow):
//   - Standalone değil, Tauri değil, localhost değil
//   - Son dismiss 14 günden önceyse VE (iOS Safari || Android+prompt yakalandı)
// İlk WS bağlantısı kurulup snapshot geldikten 8 sn sonra otomatik açılır,
// kullanıcı önce gerçek değeri görsün.

const install = useInstallPrompt();
const { wsConnected, snapshot } = useBkds();

const autoShown = ref(false);
let timer: ReturnType<typeof setTimeout> | null = null;

onMounted(() => {
  install.detect();

  // İlk değer geldikten ve WS bağlandıktan sonra timer başlat
  watch(
    () => wsConnected.value && !!snapshot.value && !autoShown.value,
    (ready) => {
      if (!ready) return;
      autoShown.value = true;
      timer = setTimeout(() => {
        if (install.shouldShow()) install.open();
      }, 8000);
    },
    { immediate: true },
  );
});

onUnmounted(() => {
  if (timer) clearTimeout(timer);
});

const onInstallClick = async () => {
  // Android: native prompt; iOS: zaten manuel rehber ekranı gösteriyoruz
  if (install.isAndroid.value && install.hasNativePrompt.value) {
    await install.triggerNative();
  }
};

const onLater = () => install.markDismissed();
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition-opacity duration-200 ease-out"
      enter-from-class="opacity-0"
      leave-active-class="transition-opacity duration-150 ease-in"
      leave-to-class="opacity-0"
    >
      <div
        v-if="install.sheetOpen.value"
        class="fixed inset-0 z-[60] bg-black/50 flex items-end sm:items-center justify-center"
        @click.self="install.close()"
      >
        <div
          class="w-full sm:max-w-md bg-canvas rounded-t-card sm:rounded-card shadow-pop px-5 pt-5 pb-[calc(20px+env(safe-area-inset-bottom))]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-title"
        >
          <div class="flex items-center gap-3 mb-3">
            <img src="/icons/apple-touch-icon-180.png" alt="" class="w-12 h-12 rounded-xl" width="48" height="48" />
            <div>
              <h2 id="install-title" class="text-xl font-bold">Ana ekrana ekle</h2>
              <p class="text-sm text-muted">BRY Takip'i bir uygulama gibi kullan</p>
            </div>
          </div>

          <p class="text-muted mb-4">Tarayıcı çubukları olmadan tam ekran. İkonu ana ekranda durur.</p>

          <!-- iOS rehberi: 3 adım -->
          <ol v-if="install.isIos.value" class="space-y-3 mb-5">
            <li class="flex items-center gap-3">
              <span class="step">1</span>
              <span>
                Aşağıdaki
                <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-surface font-semibold">
                  <Icon name="share" :size="16" />Paylaş
                </span>
                düğmesine dokun
              </span>
            </li>
            <li class="flex items-center gap-3">
              <span class="step">2</span>
              <span>Listede <strong>"Ana Ekrana Ekle"</strong> seçeneğini bul</span>
            </li>
            <li class="flex items-center gap-3">
              <span class="step">3</span>
              <span>Sağ üstte <strong>"Ekle"</strong>ye dokun</span>
            </li>
          </ol>

          <!-- Android: tek düğmeyle tarayıcının kendi penceresi -->
          <button
            v-else-if="install.isAndroid.value && install.hasNativePrompt.value"
            type="button"
            class="btn btn-primary w-full mb-3"
            @click="onInstallClick"
          >
            Yükle
          </button>

          <!-- Diğer (masaüstü tarayıcı vb.) -->
          <p v-else class="text-sm text-muted mb-5">
            Tarayıcı menüsünden "Uygulamayı yükle" seçeneğini kullanabilirsin.
          </p>

          <div class="flex gap-2">
            <button type="button" class="btn btn-quiet flex-1" @click="onLater">Daha sonra</button>
            <button v-if="install.isIos.value" type="button" class="btn btn-primary flex-1" @click="install.close()">
              Anladım
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
