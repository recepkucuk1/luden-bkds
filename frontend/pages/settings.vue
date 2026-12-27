<script setup lang="ts">
const { backendUrl, wsConnected, bryStatus } = useBkds();
// "BRY Bağlantısı" başlığı altında gösterilir: yalnız bilgisayara değil BRY'ye de bağlı olmalı
const liveConnected = computed(() => wsConnected.value && bryStatus.value.online);
const auth = useAuth();
const updater = useUpdater();
const autostart = useAutostart();
const network = useNetworkInfo();
const theme = useTheme();
const license = useLicense();
const individualFilter = useIndividualFilter();

// ── Lisans aktivasyonu ──────────────────────────────────────────
const licenseKeyInput = ref('');
const licenseError = ref<string | null>(null);
const licenseSubmitting = ref(false);
const showLicenseEdit = ref(false);

const submitLicense = async () => {
  licenseError.value = null;
  licenseSubmitting.value = true;
  try {
    const r = await license.verify(licenseKeyInput.value);
    if (r.status === 'ACTIVE' || r.status === 'PENDING') {
      licenseKeyInput.value = '';
      showLicenseEdit.value = false;
    } else if (r.status === 'NETWORK_ERROR') {
      licenseError.value = r.message ?? 'Sunucuya bağlanılamadı';
    } else {
      licenseError.value =
        r.message ?? `Lisans geçersiz (${r.status})`;
    }
  } catch (e: any) {
    licenseError.value = e?.message ?? 'Beklenmeyen hata';
  } finally {
    licenseSubmitting.value = false;
  }
};

const reverifyNow = async () => {
  licenseError.value = null;
  const r = await license.reverify(true);
  if (r?.status === 'NETWORK_ERROR') {
    licenseError.value = r.message ?? 'Sunucuya bağlanılamadı';
  }
};

// Abonelik durumu (subStatus) — license.status'dan ayrı, çünkü
// trial bitse bile license teknik olarak ACTIVE olabilir.
const subLabel = computed(() => {
  if (license.isSubTrial.value) {
    const d = license.daysUntilTrialEnd.value;
    return d !== null ? `Deneme, ${d} gün` : 'Deneme';
  }
  if (license.isSubActive.value) return 'Aktif';
  if (license.isSubCanceled.value) return 'İptal edildi (dönem sonuna kadar geçerli)';
  if (license.isSubExpired.value) return 'Süresi doldu';
  if (license.isSubPastDue.value) return 'Ödeme bekliyor';
  return 'Bilinmiyor';
});

const statusLabel = computed(() => {
  const s = license.status.value?.status;
  switch (s) {
    case 'ACTIVE': return 'Aktif';
    case 'PENDING': return 'Onay bekliyor';
    case 'EXPIRED': return 'Süresi doldu';
    case 'REVOKED': return 'İptal edilmiş';
    case 'WRONG_MACHINE': return 'Başka cihaza bağlı';
    case 'INVALID': return 'Geçersiz';
    case 'SUBSCRIPTION_INVALID': return 'Abonelik aktif değil';
    case 'NETWORK_ERROR': return 'Bağlantı sorunu';
    default: return 'Lisans yok';
  }
});

const statusVariant = computed<'green' | 'amber' | 'red' | 'gray'>(() => {
  if (license.isActive.value) return 'green';
  if (license.isPending.value) return 'amber';
  if (license.isExpired.value || license.isRevoked.value || license.isWrongMachine.value || license.isInvalid.value || license.isSubscriptionInvalid.value) return 'red';
  return 'gray';
});

const subVariant = computed<'green' | 'amber' | 'red' | 'gray'>(() => {
  if (license.isSubActive.value) return 'green';
  if (license.isSubTrial.value) return 'amber';
  if (license.isSubCanceled.value) return 'amber';
  if (license.isSubExpired.value || license.isSubPastDue.value) return 'red';
  return 'gray';
});

// Yerel bildirim — context'e göre Tauri plugin veya browser Notification API.
// İzin reddedilince platforma özel kurtarma talimatı gösterilir (URL barı yok vs).
type NotifPermission = NotificationPermission | 'unsupported';
const supported = ref(false);
const permission = ref<NotifPermission>('default');
const errorMsg = ref<string | null>(null);
const requesting = ref(false);

const testing = ref(false);
const testResult = ref<string | null>(null);
const bryInfo = ref<{ baseUrl: string; username: string; configuredAt?: string } | null>(null);

const platform = typeof navigator === 'undefined' ? '–' : navigator.platform;
const isPwa = ref(false);
const isIos = ref(false);

// Çalışma context'i — bildirim API'si ve recovery talimatı buna göre belirlenir
type Context = 'tauri-mac' | 'tauri-win' | 'mac-safari' | 'mac-chrome' | 'ios-pwa' | 'ios-safari' | 'other';
const context = ref<Context>('other');

const isInTauri = (): boolean => {
  if (typeof window === 'undefined') return false;
  return '__TAURI_INTERNALS__' in window || '__TAURI__' in window;
};

const detectContext = (): Context => {
  if (typeof window === 'undefined') return 'other';
  const ua = navigator.userAgent;
  const isMacUA = /Mac/.test(ua);
  const isWinUA = /Windows/.test(ua);
  const isIosUA = /iPad|iPhone|iPod/.test(ua);
  const standalone = window.matchMedia('(display-mode: standalone)').matches
    || (window.navigator as any).standalone === true;
  const isSafari = /Safari/.test(ua) && !/Chrome/.test(ua) && !/Edg/.test(ua) && !/CriOS/.test(ua);
  const isChrome = /Chrome/.test(ua) || /CriOS/.test(ua);

  if (isInTauri()) {
    return isWinUA ? 'tauri-win' : 'tauri-mac';
  }
  if (isIosUA && standalone) return 'ios-pwa';
  if (isIosUA) return 'ios-safari';
  if (isMacUA && isSafari) return 'mac-safari';
  if (isMacUA && isChrome) return 'mac-chrome';
  return 'other';
};

const checkSupport = async () => {
  if (typeof window === 'undefined') return;
  context.value = detectContext();

  if (isInTauri()) {
    // Tauri plugin — macOS Notification Center entegrasyonu
    try {
      const { isPermissionGranted } = await import('@tauri-apps/plugin-notification');
      const granted = await isPermissionGranted();
      supported.value = true;
      permission.value = granted ? 'granted' : 'default';
    } catch {
      supported.value = false;
      permission.value = 'unsupported';
    }
    return;
  }

  // Tarayıcı/PWA
  const ok = 'Notification' in window;
  supported.value = ok;
  permission.value = ok ? Notification.permission : 'unsupported';
};

// Pair-code (sadece Mac/localhost'ta gösterilir — backend zaten LAN'a kapatıyor)
const pairCode = ref<string | null>(null);
const pairCodeExpiresAt = ref<string | null>(null);
const deviceCount = ref<number | null>(null);
let pairRefreshTimer: ReturnType<typeof setInterval> | null = null;

const fetchPairCode = async () => {
  try {
    const r = await $fetch<{ code: string; expiresAt: string }>(
      `${backendUrl}/api/auth/pair-code`,
    );
    pairCode.value = r.code;
    pairCodeExpiresAt.value = r.expiresAt;
  } catch {
    // Telefondan açıldıysa 403 — zaten beklenen davranış
    pairCode.value = null;
  }
};

const fetchDeviceCount = async () => {
  try {
    const r = await $fetch<{ count: number }>(`${backendUrl}/api/auth/devices`);
    deviceCount.value = r.count;
  } catch {
    deviceCount.value = null;
  }
};

const revokeAll = async () => {
  try {
    await $fetch(`${backendUrl}/api/auth/revoke-all`, { method: 'POST' });
    await fetchDeviceCount();
  } catch {/* ignore */}
};

const rotatingCode = ref(false);
const rotateCode = async () => {
  rotatingCode.value = true;
  try {
    const r = await $fetch<{ code: string; expiresAt: string }>(
      `${backendUrl}/api/auth/rotate-pair-code`,
      { method: 'POST' },
    );
    pairCode.value = r.code;
    pairCodeExpiresAt.value = r.expiresAt;
  } catch {/* ignore */} finally {
    rotatingCode.value = false;
  }
};

onMounted(async () => {
  await checkSupport();
  if (typeof window !== 'undefined') {
    isPwa.value = window.matchMedia('(display-mode: standalone)').matches
      || (window.navigator as any).standalone === true;
    isIos.value = /iPad|iPhone|iPod/.test(navigator.userAgent);
  }

  // Lisans yalnızca localhost'ta — telefonda PWA olarak açıldığında
  // kendi lisans state'i değil, Mac üzerinden yönetilir
  if (auth.isLocalhost()) {
    license.loadCached();
    // Ayarlar açılınca CACHE'den bağımsız her zaman reverify — kullanıcı
    // abonelik durumunu görmek için geldi. Aksi halde site'de ödeme
    // yapılmış olsa bile app saatlerce TRIAL kabukunda kalıp yanlış
    // "Aboneliği Başlat" butonu gösteriyordu.
    if (license.status.value?.key) {
      license.reverify(true).catch(() => { /* network hatası önemli değil */ });
    }
  }
  try {
    const r = await $fetch<{ configured: boolean; info: any }>(
      `${backendUrl}/api/setup/status`,
    );
    bryInfo.value = r.info;
  } catch {
    /* sessizce geç */
  }

  if (auth.isLocalhost()) {
    await fetchPairCode();
    await fetchDeviceCount();
    await network.refresh();
    await fetchDiagnostics();
    // Hem kod hem cihaz sayısı + diagnostics her 5 sn'de bir tazelenir.
    // Localhost'ta maliyet ihmal edilebilir.
    pairRefreshTimer = setInterval(() => {
      void fetchPairCode();
      void fetchDeviceCount();
      void fetchDiagnostics();
    }, 5 * 1000);
  }

  // Sürüm bilgisi (sadece Tauri içinde anlamlı)
  await updater.loadCurrentVersion();

  // Auto-start durumu (Tauri içinde)
  await autostart.refresh();
});

const onCheckUpdate = async () => {
  const found = await updater.checkNow();
  if (!found && updater.status.value === 'idle') {
    // Banner göstermek için yapay durum tutmuyoruz; sadece test result yerine kısa metin
  }
};

const onInstallUpdate = () => {
  updater.installNow();
};

onUnmounted(() => {
  if (pairRefreshTimer) clearInterval(pairRefreshTimer);
});

const requestPermission = async () => {
  if (!supported.value) return;
  requesting.value = true;
  errorMsg.value = null;
  try {
    if (isInTauri()) {
      const { requestPermission: tauriReq } = await import(
        '@tauri-apps/plugin-notification',
      );
      const r = await tauriReq();
      permission.value = (r as NotifPermission) ?? 'default';
    } else {
      const r = await Notification.requestPermission();
      permission.value = r;
    }
    // 'denied' / 'default' durumlarında errorMsg set ETMİYORUZ — UI'da
    // zaten platform-spesifik bilgi kutusu var, çift mesaj olmasın.
  } catch (err: any) {
    errorMsg.value = err?.message || 'İzin istenemedi';
  } finally {
    requesting.value = false;
  }
};

const onTest = async () => {
  if (!supported.value || permission.value !== 'granted') return;
  testing.value = true;
  testResult.value = null;
  try {
    if (isInTauri()) {
      const { sendNotification } = await import('@tauri-apps/plugin-notification');
      await sendNotification({ title: 'BRY Takip', body: 'Yerel test bildirimi ✓' });
    } else {
      const opts: NotificationOptions = {
        body: 'Yerel test bildirimi ✓',
        icon: '/icon.svg',
        tag: 'test',
      };
      if (navigator.serviceWorker?.ready) {
        const reg = await navigator.serviceWorker.ready;
        await reg.showNotification('BRY Takip', opts);
      } else {
        new Notification('BRY Takip', opts);
      }
    }
    testResult.value = 'Bildirim gönderildi';
  } catch (err: any) {
    testResult.value = 'Hata: ' + (err?.message || 'Bilinmeyen');
  } finally {
    testing.value = false;
  }
};

const notifStatus = computed(() => {
  if (!supported.value) return { label: 'Desteklenmiyor', tone: 'gray' };
  if (permission.value === 'denied') return { label: 'Reddedildi', tone: 'red' };
  if (permission.value !== 'granted') return { label: 'Henüz açılmadı', tone: 'gray' };
  return { label: 'Aktif', tone: 'green' };
});

const PERMISSION_LABELS: Record<NotifPermission, string> = {
  default: 'Sorulmadı',
  granted: 'Verildi',
  denied: 'Reddedildi',
  unsupported: 'Desteklenmiyor',
};

const CHIPS: Record<string, string> = {
  green: 'chip-brand',
  amber: 'chip-warn',
  red: 'chip-danger',
  gray: 'chip-neutral',
};

const THEMES = [
  { v: 'system' as const, label: 'Sistem' },
  { v: 'light' as const, label: 'Aydınlık' },
  { v: 'dark' as const, label: 'Karanlık' },
];
const themePref = computed({ get: () => theme.pref.value, set: (v) => theme.setPref(v) });

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });

// iOS Safari "Web Sitesi Verileri" listesinde sitenin görüneceği şekilde — host kısmı
const shortHost = computed(() => {
  if (typeof window === 'undefined') return '';
  return window.location.hostname;
});

// ─── Yardım / Tanılama (sadece localhost'tan erişilebilir) ─────────────
interface Diagnostics {
  app: { time: string; node: string; platform: string; backendUptimeSec: number; memUsedMB: number; memTotalMB: number };
  bry: { configured: boolean; baseUrl: string | null; username: string | null };
  polling: {
    isRunning: boolean;
    consecutiveErrors: number;
    isInBackoff: boolean;
    currentDelayMs: number;
    lastSuccessAt: string | null;
    lastErrorAt: string | null;
    lastErrorMessage: string | null;
    totalPolls: number;
    totalErrors: number;
  };
  auth: { registeredDevices: number };
  secretStore: string;
}

const diagnostics = ref<Diagnostics | null>(null);
const logLines = ref<string[]>([]);
const logViewerOpen = ref(false);
const loadingDiag = ref(false);
const copyState = ref<'idle' | 'copied' | 'error'>('idle');

const fetchDiagnostics = async () => {
  loadingDiag.value = true;
  try {
    diagnostics.value = await $fetch<Diagnostics>(`${backendUrl}/api/diagnostics`);
  } catch {
    diagnostics.value = null;
  } finally {
    loadingDiag.value = false;
  }
};

const openLogViewer = async () => {
  logViewerOpen.value = true;
  try {
    const r = await $fetch<{ lines: string[]; totalLines: number; size: number; exists: boolean }>(
      `${backendUrl}/api/diagnostics/log?lines=200`,
    );
    logLines.value = r.exists ? r.lines : ['(log dosyası henüz oluşmadı, uygulama daha yeni başlatılmış olabilir)'];
  } catch (err: any) {
    logLines.value = [`Log alınamadı: ${err?.message ?? 'bilinmeyen hata'}`];
  }
};

const closeLogViewer = () => {
  logViewerOpen.value = false;
};

const copyLog = async () => {
  copyState.value = 'idle';
  try {
    const lines = [
      `=== BRY Takip Tanılama Log (${new Date().toISOString()}) ===`,
      '',
      'Sistem:',
      JSON.stringify(diagnostics.value ?? {}, null, 2),
      '',
      '=== tauri.log (son satırlar) ===',
      ...logLines.value,
    ];
    await navigator.clipboard.writeText(lines.join('\n'));
    copyState.value = 'copied';
    setTimeout(() => { copyState.value = 'idle'; }, 2500);
  } catch {
    copyState.value = 'error';
    setTimeout(() => { copyState.value = 'idle'; }, 2500);
  }
};

// Polling durumunu insancıl metne çevir
const pollingStatusText = computed(() => {
  const p = diagnostics.value?.polling;
  if (!p) return null;
  if (!p.isRunning) return { tone: 'gray', text: 'Beklemede (BRY yapılandırılmamış)' };
  if (p.isInBackoff) {
    const secs = Math.round(p.currentDelayMs / 1000);
    return { tone: 'amber', text: `Yavaş: ${p.consecutiveErrors} hata, ${secs} sn sonra yeniden deneme` };
  }
  return { tone: 'green', text: 'Aktif (her 5 saniyede bir)' };
});

const formatRelative = (iso: string | null): string => {
  if (!iso) return '–';
  const diffSec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diffSec < 60) return `${diffSec} sn önce`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} dk önce`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} sa önce`;
  return `${Math.floor(diffSec / 86400)} gün önce`;
};

// Modern tarayıcılar Notification API'sini "secure context" arkasına gizler.
// HTTPS, localhost, 127.0.0.1 = secure. LAN IP (örn. 192.168.X.X) = insecure.
// Insecure context'te requestPermission() promptu bile göstermez, sessizce reddeder.
// Tauri webview'i hariç tutuyoruz — orada native plugin var, secure context kuralı işlemez.
const notInSecureContext = computed(() => {
  if (typeof window === 'undefined') return false;
  if (isInTauri()) return false;
  return !window.isSecureContext;
});
</script>

<template>
  <main>
    <PageHeader title="Ayarlar" subtitle="Bağlantı, lisans ve bildirimler" />

    <div class="page-x pt-2 space-y-7 wide:space-y-0 wide:grid wide:grid-cols-2 wide:gap-x-8 wide:items-start">
      <div class="space-y-7">
        <!-- ── BRY bağlantısı ── -->
        <section>
          <h2 class="section-title mb-2">BRY bağlantısı</h2>
          <div class="card space-y-3">
            <div class="kv">
              <span class="text-muted">BRY sunucusu</span>
              <span v-if="bryInfo" class="truncate">{{ bryInfo.baseUrl }}</span>
              <span v-else class="chip chip-warn">Yapılandırılmamış</span>
            </div>
            <div v-if="bryInfo" class="kv">
              <span class="text-muted">Kullanıcı adı</span>
              <span class="truncate">{{ bryInfo.username }}</span>
            </div>
            <div class="kv">
              <span class="text-muted">Canlı bağlantı</span>
              <span class="chip" :class="liveConnected ? 'chip-brand' : 'chip-neutral'">
                {{ liveConnected ? 'Bağlı' : 'Bağlı değil' }}
              </span>
            </div>
            <div class="kv">
              <span class="text-muted">Uygulama adresi</span>
              <span class="truncate">{{ backendUrl }}</span>
            </div>
            <NuxtLink to="/setup?edit=1" class="btn btn-quiet w-full">BRY bilgilerini değiştir</NuxtLink>
          </div>
        </section>

        <!-- ── Lisans: sadece localhost'ta (Mac/Windows uygulaması); telefonda
             lisans kurum bazlı, bilgisayardan yönetilir ── -->
        <section v-if="auth.isLocalhost()">
          <h2 class="section-title mb-2">BRY Takip lisansı</h2>
          <div class="card space-y-3">
            <template v-if="license.status.value?.key">
              <div class="kv">
                <span class="text-muted">Plan</span>
                <span class="font-semibold">BRY Takip, 249 ₺/ay</span>
              </div>
              <div class="kv">
                <span class="text-muted">Durum</span>
                <span class="chip !whitespace-normal" :class="CHIPS[subVariant]">{{ subLabel }}</span>
              </div>
            </template>

            <!-- Deneme: bitiş tarihi ve ardından ne olacağı -->
            <template v-if="license.isSubTrial.value && license.trialEndsAt.value">
              <div class="kv">
                <span class="text-muted">Deneme bitişi</span>
                <span>{{ longDate(license.trialEndsAt.value) }}</span>
              </div>
              <p class="text-sm text-muted">
                Deneme bittikten sonra otomatik <strong class="text-ink">249 ₺ aylık tahsilat</strong> başlar.
                Deneme içinde iptal ederseniz ücret çekilmez.
              </p>
            </template>
            <!-- Aktif: sonraki aylık tahsilat -->
            <div v-else-if="license.isSubActive.value && license.currentPeriodEnd.value" class="kv">
              <span class="text-muted">Sonraki tahsilat</span>
              <span>{{ longDate(license.currentPeriodEnd.value) }}</span>
            </div>
            <!-- İptal: erişim ne zaman biter -->
            <div v-else-if="license.isSubCanceled.value && license.currentPeriodEnd.value" class="kv">
              <span class="text-muted">Erişim sonu</span>
              <span>{{ longDate(license.currentPeriodEnd.value) }}</span>
            </div>

            <div class="kv">
              <span class="text-muted">Lisans</span>
              <span class="chip" :class="CHIPS[statusVariant]">{{ statusLabel }}</span>
            </div>
            <div v-if="license.status.value?.key" class="kv">
              <span class="text-muted">Anahtar</span>
              <span class="truncate">{{ license.status.value.key }}</span>
            </div>

            <!-- Aktivasyon / değiştirme formu -->
            <form
              v-if="!license.status.value?.key || showLicenseEdit"
              class="pt-3 border-t border-line space-y-2.5"
              @submit.prevent="submitLicense"
            >
              <label for="license-key" class="block text-sm text-muted">Lisans anahtarı</label>
              <input
                id="license-key"
                v-model="licenseKeyInput"
                type="text"
                placeholder="BRY-XXXX-XXXX-XXXX-XXXX"
                autocomplete="off"
                spellcheck="false"
                class="field uppercase"
                :disabled="licenseSubmitting"
              />
              <p v-if="licenseError" class="text-sm text-danger" role="alert">{{ licenseError }}</p>
              <div class="flex gap-2">
                <button type="submit" :disabled="!licenseKeyInput.trim() || licenseSubmitting" class="btn btn-primary flex-1">
                  {{ licenseSubmitting ? 'Doğrulanıyor...' : 'Aktive et' }}
                </button>
                <button
                  v-if="license.status.value?.key && showLicenseEdit"
                  type="button"
                  class="btn btn-quiet"
                  @click="showLicenseEdit = false; licenseKeyInput = ''; licenseError = null"
                >
                  İptal
                </button>
              </div>
            </form>

            <!-- Mevcut lisans işlemleri -->
            <div v-else class="pt-3 border-t border-line space-y-2">
              <button
                v-if="license.isSubTrial.value"
                type="button"
                class="btn btn-primary w-full"
                @click="license.openCheckoutPage()"
              >
                Aboneliği başlat, 249 ₺/ay
              </button>
              <button
                v-else-if="license.isSubActive.value || license.isSubCanceled.value || license.isSubPastDue.value"
                type="button"
                class="btn btn-quiet w-full"
                @click="license.openCheckoutPage()"
              >
                Aboneliği yönet<Icon name="arrow-up-right" :size="17" />
              </button>
              <div class="flex gap-2">
                <button type="button" class="btn btn-quiet flex-1" @click="showLicenseEdit = true; licenseKeyInput = ''">
                  Lisansı değiştir
                </button>
                <button type="button" :disabled="license.verifying.value" class="btn btn-quiet flex-1" @click="reverifyNow">
                  {{ license.verifying.value ? 'Kontrol ediliyor...' : 'Yeniden doğrula' }}
                </button>
              </div>
              <p v-if="licenseError" class="text-sm text-danger" role="alert">{{ licenseError }}</p>
            </div>

            <p v-if="!license.status.value?.key" class="pt-3 border-t border-line text-sm text-muted">
              Lisans anahtarınız yoksa
              <a href="https://brytakip.com" target="_blank" class="link">brytakip.com</a>
              adresinden kurumunuzu kaydederek alabilirsiniz.
            </p>
          </div>
        </section>

        <!-- ── Cihaz eşleştirme (telefonda 403 olur, kod gelmez) ── -->
        <section v-if="auth.isLocalhost() && pairCode">
          <h2 class="section-title mb-2">Cihaz eşleştirme</h2>
          <div class="card space-y-4">
            <div>
              <p class="flex items-center gap-2.5 mb-2"><span class="step">1</span>Telefonun tarayıcısında bu adrese gidin</p>
              <p v-if="network.primaryUrl.value" class="addr">{{ network.primaryUrl.value }}</p>
              <p v-else class="text-sm text-muted">Ağ bilgisi alınıyor...</p>
              <div v-if="network.urls.value.length > 1" class="mt-2 text-sm text-muted">
                <p>Alternatif adresler:</p>
                <p v-for="alt in network.urls.value.slice(1)" :key="alt" class="select-all break-all">{{ alt }}</p>
              </div>
            </div>
            <FirewallHelp v-if="network.isWindowsTauri.value" />

            <div>
              <p class="flex items-center gap-2.5 mb-2"><span class="step">2</span>Telefonda bu kodu girin</p>
              <p class="pair-code">{{ pairCode }}</p>
            </div>
            <div class="kv">
              <span class="text-muted">Kayıtlı cihaz</span>
              <span class="font-semibold">{{ deviceCount ?? '–' }}</span>
            </div>
            <p class="text-sm text-muted">
              Aynı kod 10 dakika boyunca birden çok telefonu eşleştirmek için kullanılabilir.
              10 dakika sonra ya da "Kodu yenile"ye basınca yenisi üretilir.
            </p>
            <div class="flex flex-wrap gap-2">
              <button type="button" class="btn btn-quiet" :disabled="rotatingCode" @click="rotateCode">
                {{ rotatingCode ? 'Yenileniyor...' : 'Kodu yenile' }}
              </button>
              <ConfirmButton
                question="Eşleştirilmiş tüm telefonların erişimi kesilecek."
                confirm-label="Evet, iptal et"
                :disabled="!deviceCount"
                @confirm="revokeAll"
              >
                Tüm cihaz erişimini iptal et
              </ConfirmButton>
            </div>
          </div>
        </section>
      </div>

      <div class="space-y-7">
        <!-- ── Birey filtresi ── -->
        <section>
          <h2 class="section-title mb-2">Birey filtresi</h2>
          <NuxtLink to="/birey-filtresi" class="card flex items-center gap-3 hover:bg-surface2">
            <span class="flex-1 min-w-0">
              <span class="block font-semibold">
                {{ individualFilter.isEnabled.value
                  ? `${individualFilter.selectedCount.value} birey görünüyor`
                  : 'Tüm bireyler görünüyor' }}
              </span>
              <span class="block text-sm text-muted">
                Listeyi yalnız ilgilendiğin kişilerle sınırla. Diğer cihazlar etkilenmez.
              </span>
            </span>
            <Icon name="chevron-right" :size="20" class="flex-none text-muted" />
          </NuxtLink>
        </section>

        <!-- ── Veli ekranı (yalnız bilgisayarda) ── -->
        <section v-if="auth.isLocalhost()">
          <h2 class="section-title mb-2">Veli ekranı</h2>
          <NuxtLink to="/veli-ekrani" class="card flex items-center gap-3 hover:bg-surface2">
            <span class="flex-1 min-w-0">
              <span class="block font-semibold">Girişteki televizyon</span>
              <span class="block text-sm text-muted">
                Veliler son giriş ve çıkışları televizyonda görür.
              </span>
            </span>
            <Icon name="chevron-right" :size="20" class="flex-none text-muted" />
          </NuxtLink>
        </section>

        <!-- ── Görünüm ── -->
        <section>
          <h2 class="section-title mb-2">Görünüm</h2>
          <SegmentedTabs v-model="themePref" :options="THEMES" label="Tema" />
          <p class="mt-2 text-sm text-muted">
            "Sistem" cihazınızın tercihini izler. "Aydınlık" veya "Karanlık" seçerseniz uygulama hep o modda kalır.
          </p>
        </section>

        <!-- ── Sürüm, güncelleme, otomatik başlatma (sadece Tauri içinde) ── -->
        <section v-if="updater.isInTauri()">
          <h2 class="section-title mb-2">Uygulama</h2>
          <div class="card space-y-3">
            <div class="kv">
              <span class="text-muted">Sürüm</span>
              <span>{{ updater.currentVersion.value ?? '–' }}</span>
            </div>
            <div v-if="updater.updateAvailable.value" class="kv">
              <span class="text-muted">Yeni sürüm</span>
              <span class="font-semibold text-brand-ink">{{ updater.updateAvailable.value.version }}</span>
            </div>

            <div class="flex items-center gap-4">
              <div class="flex-1 min-w-0">
                <p class="font-semibold">Bilgisayar açılınca otomatik başlat</p>
                <p class="text-sm text-muted">
                  Açıkken bilgisayar yeniden başlayınca uygulama arka planda kendiliğinden açılır.
                  Pencere kapalı kalır, tray ikonundan açabilirsiniz.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                :aria-checked="!!autostart.enabled.value"
                aria-label="Bilgisayar açılınca otomatik başlat"
                class="relative flex-none w-[52px] h-8 rounded-full transition-colors disabled:opacity-50"
                :class="autostart.enabled.value ? 'bg-brand' : 'bg-rest'"
                :disabled="autostart.busy.value || autostart.enabled.value === null"
                @click="autostart.toggle()"
              >
                <span
                  class="absolute top-1 left-1 w-6 h-6 rounded-full bg-canvas transition-transform"
                  :class="autostart.enabled.value ? 'translate-x-5' : ''"
                />
              </button>
            </div>
            <p v-if="autostart.errorMsg.value" class="text-sm text-danger" role="alert">{{ autostart.errorMsg.value }}</p>
            <p v-if="updater.errorMsg.value" class="text-sm text-danger" role="alert">{{ updater.errorMsg.value }}</p>

            <div class="flex flex-wrap gap-2">
              <button
                v-if="updater.updateAvailable.value"
                type="button"
                class="btn btn-primary"
                :disabled="updater.status.value === 'downloading'"
                @click="onInstallUpdate"
              >
                {{ updater.status.value === 'downloading' ? 'İndiriliyor...' : 'Şimdi güncelle' }}
              </button>
              <button
                type="button"
                class="btn btn-quiet"
                :disabled="updater.status.value === 'checking' || updater.status.value === 'downloading'"
                @click="onCheckUpdate"
              >
                {{ updater.status.value === 'checking' ? 'Kontrol ediliyor...' : 'Güncelleme kontrol et' }}
              </button>
            </div>
            <p
              v-if="updater.status.value === 'idle' && !updater.updateAvailable.value && !updater.errorMsg.value"
              class="text-sm text-muted"
            >
              Güncellemeler arkaplanda kontrol edilir, yeni sürüm çıkınca burada bildirilir.
            </p>
          </div>
        </section>

        <!-- ── Yerel bildirim ── -->
        <section>
          <h2 class="section-title mb-2">Yerel bildirim</h2>

          <!-- HTTPS olmadan yerel ağ adresinden erişim: tarayıcı Notification API'sini
               kapatır. Tauri uygulaması bu durumdan etkilenmez. -->
          <div v-if="notInSecureContext" class="card space-y-2.5 text-sm text-muted">
            <p class="text-base font-semibold text-ink">Kilit ekranı bildirimi şu an aktif değil</p>
            <p>
              Modern tarayıcılar (Safari, Chrome vb.) güvenli bağlantı (HTTPS) olmayan adreslerde
              bildirim göndermez. Bu uygulamaya yerel ağ üzerinden HTTP ile bağlandığınız için tarayıcı
              bildirim iznini sessizce reddediyor. Kısıtlamayı uygulama değil, tarayıcı koyuyor.
            </p>
            <p>
              <strong class="text-ink">Bunun yerine:</strong> uygulama açıkken yeni giriş-çıkış olduğunda
              ekranın üstünde <strong class="text-ink">canlı bildirim şeridi</strong> görünür. Telefon
              kilitliyken veya uygulama kapalıyken bildirim gelmez.
            </p>
            <p>
              <strong class="text-ink">Tam bildirim takibi için</strong> bilgisayardaki BRY Takip
              uygulamasını kullanın; kilit ekranı dahil her durumda bildirim gönderir.
            </p>
          </div>

          <div v-else class="card space-y-3">
            <div class="kv">
              <span class="text-muted">Durum</span>
              <span class="chip" :class="CHIPS[notifStatus.tone]">{{ notifStatus.label }}</span>
            </div>
            <div class="kv">
              <span class="text-muted">İzin durumu</span>
              <span>{{ PERMISSION_LABELS[permission] }}</span>
            </div>
            <p class="text-sm text-muted">
              Bildirimler yalnızca yerel ağda çalışır. Veriniz kurum dışına çıkmaz; Apple veya Google
              sunucuları kullanılmaz. Telefon kurum WiFi'sinden ayrıldığında bildirim gelmez.
            </p>
            <p v-if="errorMsg" class="text-sm text-danger" role="alert">{{ errorMsg }}</p>

            <!-- iOS Safari (ana ekrandan açılmamış): Ana Ekrana Ekle gerekiyor -->
            <StatusStrip v-if="context === 'ios-safari'" tone="warn" title="Safari modundasınız">
              iPhone'da bildirim almak için bu sayfayı <strong>Ana Ekrana Ekle</strong>meniz gerekir.
              Safari'nin paylaş düğmesine basın → <strong>"Ana Ekrana Ekle"</strong> → ana ekrandaki
              ikonu açın → izin verin.
            </StatusStrip>

            <!-- Reddedildi: platforma göre geri açma adımları -->
            <StatusStrip v-if="permission === 'denied'" tone="warn" title="İzin reddedilmiş, geri açmak için:">
              <ol v-if="context === 'tauri-mac'" class="list-decimal pl-5 space-y-0.5">
                <li>Apple menüsü → <strong>Sistem Ayarları</strong></li>
                <li><strong>Bildirimler</strong> bölümüne girin</li>
                <li>Listeden <strong>BRY Takip</strong>'i bulun</li>
                <li>"Bildirimlere izin ver" seçeneğini açın</li>
                <li>Bu uygulamayı tray'den çıkış yapıp yeniden açın</li>
              </ol>
              <ol v-else-if="context === 'tauri-win'" class="list-decimal pl-5 space-y-0.5">
                <li>Başlat → <strong>Ayarlar</strong> → <strong>Sistem</strong> → <strong>Bildirimler</strong></li>
                <li>Listeden <strong>BRY Takip</strong>'i bulun</li>
                <li>Bildirimleri açın</li>
                <li>Uygulamayı yeniden başlatın</li>
              </ol>
              <ol v-else-if="context === 'mac-safari'" class="list-decimal pl-5 space-y-0.5">
                <li>Menü çubuğu → <strong>Safari → Ayarlar</strong> (⌘,)</li>
                <li><strong>Web Siteleri</strong> sekmesi → <strong>Bildirimler</strong></li>
                <li>Bu sitenin satırını bulup <strong>"İzin Ver"</strong> seçin</li>
                <li>Bu sayfayı yenileyin</li>
              </ol>
              <ol v-else-if="context === 'mac-chrome'" class="list-decimal pl-5 space-y-0.5">
                <li>Adres çubuğunun solundaki <strong>kilit / ünlem ikonuna</strong> tıklayın</li>
                <li><strong>Site ayarları</strong>'na girin</li>
                <li><strong>Bildirimler</strong>'i <strong>"İzin ver"</strong> yapın</li>
                <li>Sayfayı yenileyin</li>
              </ol>
              <ol v-else-if="context === 'ios-pwa'" class="list-decimal pl-5 space-y-0.5">
                <li>Ana ekrandaki <strong>BRY Takip</strong> ikonunu basılı tutun → <strong>Uygulamayı Sil</strong></li>
                <li>iPhone <strong>Ayarlar</strong> → <strong>Safari</strong> → <strong>Gelişmiş</strong> → <strong>Web Sitesi Verileri</strong></li>
                <li>Bu adresi (örn. {{ shortHost }}) bulup <strong>silin</strong></li>
                <li>Safari'de bu sayfayı tekrar açın → paylaş → <strong>Ana Ekrana Ekle</strong></li>
                <li>Ana ekrandan açıp izin verin</li>
              </ol>
              <p v-else>
                Tarayıcı/sistem ayarlarından bu site/uygulama için bildirim iznini "İzin ver" yapıp
                sayfayı yenileyin.
              </p>
            </StatusStrip>

            <!-- Reddedildiyse tarayıcı tekrar sormaz; düğme yerine yukarıdaki adımlar görünür -->
            <button
              v-if="permission === 'default' && supported"
              type="button"
              class="btn btn-primary w-full"
              :disabled="requesting || (isIos && !isPwa)"
              @click="requestPermission"
            >
              {{ requesting ? 'İzin isteniyor...' : 'Bildirim iznini aç' }}
            </button>
            <button v-if="permission === 'granted'" type="button" class="btn btn-quiet w-full" :disabled="testing" @click="onTest">
              {{ testing ? 'Gönderiliyor...' : 'Test bildirimi göster' }}
            </button>
            <p v-if="testResult" class="text-sm text-muted" role="status">{{ testResult }}</p>
          </div>
        </section>

        <!-- ── Cihaz ── -->
        <section>
          <h2 class="section-title mb-2">Cihaz</h2>
          <div class="card space-y-3">
            <div class="kv">
              <span class="text-muted">Platform</span>
              <span>{{ isIos ? 'iOS' : platform }}</span>
            </div>
            <div class="kv">
              <span class="text-muted">PWA modu</span>
              <span>{{ isPwa ? 'Evet' : 'Hayır (tarayıcı)' }}</span>
            </div>
            <div class="kv">
              <span class="text-muted">Service Worker</span>
              <span>{{ supported ? 'Destekleniyor' : 'Desteklenmiyor' }}</span>
            </div>
          </div>
        </section>

        <!-- ── Sistem durumu (sadece bilgisayarda) ── -->
        <section v-if="auth.isLocalhost()">
          <h2 class="section-title mb-2">Sistem durumu</h2>
          <div class="card space-y-3">
            <div class="kv">
              <span class="text-muted">BRY bağlantısı</span>
              <span v-if="pollingStatusText" class="chip !whitespace-normal !flex-initial" :class="CHIPS[pollingStatusText.tone]">
                {{ pollingStatusText.text }}
              </span>
              <span v-else class="text-muted">…</span>
            </div>
            <div v-if="diagnostics?.polling.lastSuccessAt" class="kv">
              <span class="text-muted">Son başarılı senkronizasyon</span>
              <span>{{ formatRelative(diagnostics.polling.lastSuccessAt) }}</span>
            </div>
            <StatusStrip v-if="bryStatus.macBlocked" tone="warn" title="Mac, BRY Takip'in kurum ağına çıkmasını engelliyor">
              <MacNetworkSteps />
            </StatusStrip>
            <StatusStrip
              v-else-if="diagnostics?.polling.isInBackoff && diagnostics?.polling.lastErrorMessage"
              tone="warn"
              title="Son hata"
              :detail="diagnostics.polling.lastErrorMessage"
            />
            <template v-if="diagnostics">
              <div class="kv">
                <span class="text-muted">Çalışma süresi</span>
                <span>{{ Math.floor(diagnostics.app.backendUptimeSec / 60) }} dk</span>
              </div>
              <div class="kv">
                <span class="text-muted">Bellek kullanımı</span>
                <span>{{ diagnostics.app.memUsedMB }} / {{ diagnostics.app.memTotalMB }} MB</span>
              </div>
              <div class="kv">
                <span class="text-muted">Şifre saklama</span>
                <span>{{ diagnostics.secretStore }}</span>
              </div>
            </template>

            <button v-if="!logViewerOpen" type="button" class="btn btn-quiet w-full" @click="openLogViewer">
              Tanılama log'unu göster
            </button>
            <div v-else class="pt-3 border-t border-line space-y-2.5">
              <div class="flex items-center justify-between">
                <p class="font-semibold">Son 200 satır</p>
                <button type="button" class="icon-btn -my-2 -mr-2" aria-label="Log'u kapat" @click="closeLogViewer">
                  <Icon name="x" :size="19" />
                </button>
              </div>
              <pre class="font-mono text-xs bg-canvas border border-line rounded-ctl p-3 max-h-64 overflow-auto whitespace-pre-wrap break-words">{{ logLines.join('\n') }}</pre>
              <button type="button" class="btn btn-primary w-full" @click="copyLog">
                {{ copyState === 'copied' ? 'Kopyalandı' : (copyState === 'error' ? 'Kopyalanamadı' : 'Tümünü kopyala') }}
              </button>
              <p class="text-sm text-muted">Sorun bildirirken bu metni paylaşın.</p>
            </div>
          </div>
        </section>
      </div>
    </div>

    <p class="page-x mt-8 text-center text-sm text-muted">
      Bildirimler için bilgisayarın açık olması ve telefonun kurum WiFi'sinde olması gerekir.
    </p>
  </main>
</template>
