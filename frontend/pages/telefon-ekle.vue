<script setup lang="ts">
/**
 * Telefon Ekle — yeni telefonu uygulamaya eşler.
 *
 * Mac/PC üzerinde açılır (auth.isLocalhost()). Telefon QR'ı tarar veya
 * tarayıcıdan adresi açar, 6 haneli kodu girer, eşleme tamamlanır.
 *
 * Backend zaten /api/auth/pair-code (10 dk geçerli) ve /api/auth/pair
 * (kodu doğrula, device token ver) endpoint'lerini sağlıyor.
 */
import QRCode from 'qrcode';

const { backendUrl } = useBkds();
const auth = useAuth();
const network = useNetworkInfo();

const pairCode = ref<string | null>(null);
const pairCodeExpiresAt = ref<string | null>(null);
const deviceCount = ref<number | null>(null);
const qrSvg = ref<string>('');
const rotating = ref(false);
const copied = ref(false);
let pairTimer: ReturnType<typeof setInterval> | null = null;

async function fetchPairCode() {
  try {
    const r = await $fetch<{ code: string; expiresAt: string }>(
      `${backendUrl}/api/auth/pair-code`,
    );
    pairCode.value = r.code;
    pairCodeExpiresAt.value = r.expiresAt;
  } catch {
    pairCode.value = null;
  }
}

async function fetchDeviceCount() {
  try {
    const r = await $fetch<{ count: number }>(`${backendUrl}/api/auth/devices`);
    deviceCount.value = r.count;
  } catch {
    deviceCount.value = null;
  }
}

async function rotateCode() {
  rotating.value = true;
  try {
    const r = await $fetch<{ code: string; expiresAt: string }>(
      `${backendUrl}/api/auth/rotate-pair-code`,
      { method: 'POST' },
    );
    pairCode.value = r.code;
    pairCodeExpiresAt.value = r.expiresAt;
  } catch {
    /* ignore */
  } finally {
    rotating.value = false;
  }
}

// QR içeriği: telefondan açılacak adres + kod (telefon ekrandan kodu tekrar
// girmek zorunda kalmasın diye URL'e ?code=XXXXXX append ediyoruz; pair sayfası
// query'den okuyup otomatik dolduracak)
const qrUrl = computed(() => {
  const base = network.primaryUrl.value;
  if (!base) return '';
  const sep = base.includes('?') ? '&' : '?';
  return pairCode.value ? `${base}/pair${sep}code=${pairCode.value}` : `${base}/pair`;
});

async function regenerateQr() {
  if (!qrUrl.value) {
    qrSvg.value = '';
    return;
  }
  try {
    qrSvg.value = await QRCode.toString(qrUrl.value, {
      type: 'svg',
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 240,
      color: {
        dark: '#0d1130', // --c-ink (açık görünüm)
        light: '#ffffff',
      },
    });
  } catch {
    qrSvg.value = '';
  }
}

async function copyUrl() {
  if (!network.primaryUrl.value) return;
  try {
    await navigator.clipboard.writeText(`${network.primaryUrl.value}/pair`);
    copied.value = true;
    setTimeout(() => { copied.value = false; }, 1500);
  } catch {/* ignore */}
}

// Kod veya URL değiştiğinde QR'ı yeniden üret
watch([qrUrl], regenerateQr, { immediate: false });

onMounted(async () => {
  if (!auth.isLocalhost()) return;
  await network.refresh();
  await fetchPairCode();
  await fetchDeviceCount();
  await regenerateQr();
  pairTimer = setInterval(() => {
    void fetchPairCode();
    void fetchDeviceCount();
  }, 5_000);
});

onUnmounted(() => {
  if (pairTimer) clearInterval(pairTimer);
});
</script>

<template>
  <main>
    <PageHeader title="Telefon ekle" subtitle="Telefon kurum WiFi'sinde olmalı" />

    <div class="page-x">
      <StatusStrip v-if="!auth.isLocalhost()" tone="warn" icon="phone" title="Bu ekran sadece bilgisayar üzerinde gösterilir.">
        BRY Takip uygulamasını Mac veya Windows'a kurun, ardından "Telefon ekle"ye basın.
      </StatusStrip>

      <div v-else class="space-y-4 desk:space-y-0 desk:grid desk:grid-cols-[340px_minmax(0,1fr)] desk:gap-5 desk:items-start">
        <section class="card text-center">
          <h2 class="section-title mb-3">QR'ı telefonla okutun</h2>
          <div v-if="qrSvg" class="bg-white rounded-ctl p-3 mx-auto max-w-[260px]" v-html="qrSvg" />
          <div v-else class="mx-auto max-w-[260px] h-[260px] rounded-ctl bg-surface2 text-muted grid place-items-center">
            QR hazırlanıyor...
          </div>
          <p class="text-sm text-muted mt-3">
            QR hem adresi hem 6 haneli kodu içerir, telefonda bir şey yazmaya gerek kalmaz.
          </p>
        </section>

        <div class="space-y-4">
          <section class="card space-y-4">
            <h2 class="section-title">Ya da elle girin</h2>
            <div>
              <p class="flex items-center gap-2.5 mb-2"><span class="step">1</span>Telefon tarayıcısında bu adresi açın</p>
              <div class="flex flex-col desk:flex-row desk:items-center gap-2">
                <p v-if="network.primaryUrl.value" class="addr desk:flex-1">{{ network.primaryUrl.value }}/pair</p>
                <p v-else class="desk:flex-1 text-sm text-muted">Ağ adresi alınıyor...</p>
                <button type="button" class="btn btn-quiet" :disabled="!network.primaryUrl.value" @click="copyUrl">
                  {{ copied ? 'Kopyalandı' : 'Kopyala' }}
                </button>
              </div>
              <div v-if="network.urls.value.length > 1" class="mt-2 text-sm text-muted">
                <p>Alternatif adresler:</p>
                <p v-for="alt in network.urls.value.slice(1)" :key="alt" class="select-all break-all">{{ alt }}/pair</p>
              </div>
            </div>
            <FirewallHelp v-if="network.isWindowsTauri.value" />

            <div>
              <p class="flex items-center gap-2.5 mb-2"><span class="step">2</span>Telefonda bu kodu girin</p>
              <p class="pair-code">{{ pairCode ?? '––––––' }}</p>
              <div class="flex items-center justify-between mt-1 text-sm text-muted">
                <span>10 dk geçerli</span>
                <button type="button" class="link min-h-[44px] disabled:opacity-50" :disabled="rotating" @click="rotateCode">
                  {{ rotating ? 'Yenileniyor...' : 'Kodu yenile' }}
                </button>
              </div>
            </div>
          </section>

          <section class="rounded-card bg-brand-soft p-4 flex items-center justify-between gap-4">
            <div>
              <p class="font-semibold text-brand-ink">Şu an eşli telefon</p>
              <p class="text-sm">Yeni eşleme yapınca buradaki sayı artar.</p>
            </div>
            <span class="text-3xl font-bold text-brand-ink">{{ deviceCount ?? '–' }}</span>
          </section>

          <NuxtLink to="/settings" class="btn w-full text-brand-ink">Cihaz yönetimi: Ayarlar<Icon name="chevron-right" :size="17" /></NuxtLink>
        </div>
      </div>
    </div>
  </main>
</template>
