<script setup lang="ts">
// Bildirim izni JIT prompt — ilk aktivite geldikten sonra mini-kart ile sor.
// Settings'teki tam akışa karşı bu hafif & opsiyonel; "şimdi izin ver" veya
// "daha sonra" → 30 gün hatırla.
//
// iOS PWA edge case: tarayıcıda açıkken Notification API var ama izin
// alındığında çalışmaz — sadece standalone modda gerçek bildirim gönderir.
// Tarayıcıdan açıldıysa "Önce ana ekrana ekleyin" şeklinde install prompt'a
// yönlendiriyoruz.

const DISMISS_KEY = 'brytakip-notif-prompt-dismissed-at';
const DISMISS_DAYS = 30;

const { lastNotification } = useBkds();
const install = useInstallPrompt();

const visible = ref(false);
const requesting = ref(false);
const isStandalone = ref(false);
const isIos = ref(false);
const isTauri = ref(false);
const isSupported = ref(false);

const detect = () => {
  if (typeof window === 'undefined') return;
  isStandalone.value =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as any).standalone === true;
  isIos.value = /iPad|iPhone|iPod/.test(navigator.userAgent);
  isTauri.value = '__TAURI_INTERNALS__' in window || '__TAURI__' in window;
  isSupported.value = 'Notification' in window || isTauri.value;
};

const shouldOffer = (): boolean => {
  if (!isSupported.value) return false;
  if (isTauri.value) return false; // Mac/Win uygulamada settings'ten yönetilir
  if (typeof window === 'undefined') return false;
  // Sadece localhost dışında — telefondaki PWA
  const loc = window.location;
  if (loc.hostname === 'localhost' || loc.hostname === '127.0.0.1') return false;
  if (!('Notification' in window)) return false;
  if (Notification.permission !== 'default') return false; // zaten karar verilmiş
  try {
    const d = localStorage.getItem(DISMISS_KEY);
    if (d && Date.now() - Number(d) < DISMISS_DAYS * 24 * 60 * 60 * 1000) return false;
  } catch { /* ignore */ }
  return true;
};

const dismiss = () => {
  try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* ignore */ }
  visible.value = false;
};

const accept = async () => {
  // iOS edge: tarayıcıda izin verirse bile bildirim çalışmaz — install'a yönlendir
  if (isIos.value && !isStandalone.value) {
    visible.value = false;
    install.open();
    return;
  }
  requesting.value = true;
  try {
    const r = await Notification.requestPermission();
    if (r !== 'default') dismiss();
  } catch {
    dismiss();
  } finally {
    requesting.value = false;
  }
};

onMounted(() => {
  detect();
  // İlk gerçek aktivite geldiğinde tetikle — kullanıcı bildirimin değerini görsün
  watch(
    () => lastNotification.value,
    (n) => {
      if (n && shouldOffer()) visible.value = true;
    },
  );
});
</script>

<template>
  <Transition
    enter-active-class="transition duration-200 ease-out"
    enter-from-class="opacity-0 translate-y-2"
    leave-active-class="transition duration-150 ease-in"
    leave-to-class="opacity-0 translate-y-2"
  >
    <!-- Telefonda alttaki sekme çubuğunun üstünde durur -->
    <div
      v-if="visible"
      class="fixed left-3 right-3 bottom-[calc(80px+env(safe-area-inset-bottom))] sm:left-auto sm:right-4 sm:w-[340px] desk:bottom-4
             z-50 bg-canvas border border-line rounded-card shadow-pop p-4"
      role="dialog"
      aria-labelledby="notif-optin-title"
    >
      <div class="flex items-start gap-3">
        <Icon name="bell" :size="22" class="flex-none mt-0.5 text-brand-ink" />
        <div class="flex-1 min-w-0">
          <p id="notif-optin-title" class="font-bold">Bildirimleri aç</p>
          <p class="text-sm text-muted">
            <template v-if="isIos && !isStandalone">
              Önce uygulamayı ana ekrana ekleyin, sonra bildirim alabilirsiniz.
            </template>
            <template v-else>
              Yeni giriş-çıkışlarda bildirim gelsin. Sadece kurum ağındayken.
            </template>
          </p>
        </div>
        <button type="button" class="icon-btn -mt-2.5 -mr-2.5" aria-label="Kapat" @click="dismiss">
          <Icon name="x" :size="18" />
        </button>
      </div>
      <div class="flex gap-2 mt-3">
        <button type="button" class="btn btn-quiet flex-1" @click="dismiss">Şimdi değil</button>
        <button type="button" :disabled="requesting" class="btn btn-primary flex-1" @click="accept">
          {{ requesting ? 'İsteniyor...' : (isIos && !isStandalone ? 'Ana ekrana ekle' : 'Bildirimleri aç') }}
        </button>
      </div>
    </div>
  </Transition>
</template>
