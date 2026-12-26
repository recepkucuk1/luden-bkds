<script setup lang="ts">
/**
 * Veli ekranı: girişteki televizyonu açar, kapatır, eşler. Yalnız bilgisayarda.
 *
 * Televizyondaki sayfa burada değil: public/ekran.html
 * Uçlar: backend/src/routes/screen.ts
 */
interface ScreenSettings {
  enabled: boolean;
  code: string | null;
  expiresAt: string | null;
  activeScreens: number;
}

const { backendUrl } = useBkds();
const auth = useAuth();
const network = useNetworkInfo();

const settings = ref<ScreenSettings | null>(null);
const failed = ref(false);
const busy = ref(false);
let timer: ReturnType<typeof setInterval> | null = null;

async function call(path: string, method: 'GET' | 'POST' = 'GET') {
  try {
    settings.value = await $fetch<ScreenSettings>(`${backendUrl}/api/screen/${path}`, { method });
    failed.value = false;
  } catch {
    failed.value = true;
  }
}

async function change(path: 'enable' | 'disable') {
  busy.value = true;
  await call(path, 'POST');
  busy.value = false;
}

/** Uygulama penceresinde değil, bilgisayarın tarayıcısında açılır: ikinci ekrana taşınıp tam ekran yapılır. */
async function openHere() {
  const url = `http://localhost:${getBackendPort()}/ekran`;
  if ('__TAURI_INTERNALS__' in window || '__TAURI__' in window) {
    try {
      const { open } = await import('@tauri-apps/plugin-shell');
      await open(url);
      return;
    } catch {
      /* aşağıdaki yolla dene */
    }
  }
  window.open(url, '_blank', 'noopener');
}

onMounted(async () => {
  if (!auth.isLocalhost()) return;
  await Promise.all([network.refresh(), call('settings')]);
  timer = setInterval(() => {
    if (!busy.value) void call('settings');
  }, 5_000);
});

onUnmounted(() => {
  if (timer) clearInterval(timer);
});
</script>

<template>
  <main>
    <PageHeader title="Veli ekranı" subtitle="Girişteki televizyon" back="/settings" back-label="Ayarlara dön" />

    <div class="page-x">
      <StatusStrip v-if="!auth.isLocalhost()" tone="warn" title="Bu sayfa sadece bilgisayarda açılır.">
        Kurumdaki bilgisayarda BRY Takip'i açıp Ayarlar, Veli ekranı bölümüne girin.
      </StatusStrip>

      <div v-else class="space-y-4 max-w-[760px]">
        <StatusStrip v-if="failed" tone="danger" title="Uygulamaya ulaşılamadı.">
          Birkaç saniyede bir yeniden denenir. Sürerse BRY Takip'i kapatıp açın.
        </StatusStrip>

        <template v-if="settings && !settings.enabled">
          <section class="card space-y-4">
            <p>
              Girişe koyduğunuz televizyonda öğrencilerin son giriş ve çıkışları görünür. Veli, çocuğunun
              okunup okunmadığını kimseye sormadan anlar.
            </p>
            <p>
              Adlar BKDS'deki gibi maskeli yazılır. Fotoğraf, TC ve engel bilgisi ekrana gitmez; personel görünmez.
            </p>
            <button type="button" class="btn btn-primary" :disabled="busy" @click="change('enable')">
              Veli ekranını aç
            </button>
          </section>
          <StatusStrip tone="info" icon="shield" title="Velileri bilgilendirmek kurumun sorumluluğundadır.">
            Ekranı, girişten geçen herkes görür. Açmadan önce velilere haber verin.
          </StatusStrip>
        </template>

        <template v-else-if="settings">
          <section class="rounded-card bg-brand-soft p-4 flex items-center justify-between gap-4">
            <div>
              <p class="font-semibold text-brand-ink">Şu an açık ekran</p>
              <p class="text-sm">Televizyon bağlanınca buradaki sayı artar.</p>
            </div>
            <span class="text-3xl font-bold text-brand-ink">{{ settings.activeScreens }}</span>
          </section>

          <section class="card space-y-4">
            <h2 class="section-title">Televizyon bu bilgisayara kabloyla bağlıysa</h2>
            <p>Ekranı açın, açılan pencereyi televizyona taşıyıp "Tam ekran"a basın. Kod gerekmez.</p>
            <button type="button" class="btn btn-primary" @click="openHere">
              Bu bilgisayarda aç<Icon name="arrow-up-right" :size="17" />
            </button>
          </section>

          <section class="card space-y-4">
            <h2 class="section-title">Televizyona ayrı bir cihaz bağlıysa</h2>
            <p class="text-sm text-muted">
              Android TV kutusu, eski bir dizüstü ya da tablet olabilir. Bu bilgisayarla aynı ağda olmalı.
            </p>
            <div>
              <p class="flex items-center gap-2.5 mb-2"><span class="step">1</span>Cihazın tarayıcısında bu adresi açın</p>
              <p v-if="network.primaryUrl.value" class="addr">{{ network.primaryUrl.value }}/ekran</p>
              <p v-else class="text-sm text-muted">Ağ adresi alınıyor...</p>
              <div v-if="network.urls.value.length > 1" class="mt-2 text-sm text-muted">
                <p>Açılmazsa şunları deneyin:</p>
                <p v-for="alt in network.urls.value.slice(1)" :key="alt" class="select-all break-all">{{ alt }}/ekran</p>
              </div>
            </div>
            <div>
              <p class="flex items-center gap-2.5 mb-2"><span class="step">2</span>Çıkan ekrana bu kodu girin</p>
              <p class="pair-code">{{ settings.code }}</p>
              <p class="mt-1 text-sm text-muted">Bir kez girilir. Kod 10 dakikada bir değişir.</p>
            </div>
            <FirewallHelp v-if="network.isWindowsTauri.value" device="Televizyon" />
          </section>

          <section class="card">
            <h2 class="section-title mb-2">Ekran hep açık kalsın diye</h2>
            <ul class="list-disc pl-5 space-y-1.5">
              <li>Televizyonda ve bağlı cihazda uyku ile ekran koruyucuyu kapatın.</li>
              <li>Tarayıcının açılış sayfasını yukarıdaki adres yapın.</li>
              <li>Bu bilgisayarın açık kalması gerekir. Adresi değişmesin diye modemden sabit IP verin.</li>
            </ul>
          </section>

          <ConfirmButton
            question="Televizyondaki liste kapanacak. Yeniden açarsanız televizyona kodu tekrar girmeniz gerekir."
            confirm-label="Evet, kapat"
            :disabled="busy"
            @confirm="change('disable')"
          >
            Veli ekranını kapat
          </ConfirmButton>
        </template>
      </div>
    </div>
  </main>
</template>
