<script setup lang="ts">
definePageMeta({
  // Setup sayfası middleware'siz; her zaman erişilebilir
  layout: false,
});

const { backendUrl } = useBkds();
const autostart = useAutostart();
const network = useNetworkInfo();
const router = useRouter();
const route = useRoute();

// Done step için pair code çek
const pairCode = ref<string | null>(null);
const fetchPairCode = async () => {
  try {
    const r = await $fetch<{ code: string }>(`${backendUrl}/api/auth/pair-code`);
    pairCode.value = r.code;
  } catch {
    pairCode.value = null;
  }
};

// Düzenleme modu — Settings'ten gelinmiş, karşılamayı atla
const isEdit = computed(() => route.query.edit === '1');

type Step = 'welcome' | 'url' | 'credentials' | 'done';
const currentStep = ref<Step>(isEdit.value ? 'url' : 'welcome');

const baseUrl = ref('');
const username = ref('');
const password = ref('');

const submitting = ref(false);
const errorMsg = ref<string | null>(null);
const macBlocked = ref(false);

onMounted(async () => {
  // Edit modunda mevcut config'i yükle (şifre dönmez güvenlik için)
  if (isEdit.value) {
    try {
      const r = await $fetch<{ configured: boolean; info: any }>(
        `${backendUrl}/api/setup/status`,
      );
      if (r.info) {
        baseUrl.value = r.info.baseUrl ?? '';
        username.value = r.info.username ?? '';
      }
    } catch {
      /* yeni kurulum, sessizce geç */
    }
  }
});

// ── Step 1: URL format doğrulaması ──────────────────────────────
// Sadece syntax kontrolü; gerçek bağlanılabilirlik step 2'de credential
// testiyle birlikte doğrulanır (gereksiz round-trip yok)
const isValidUrl = computed(() => {
  const v = baseUrl.value.trim();
  if (!v) return false;
  try {
    const u = new URL(v);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
});

// ── Step 2: Test + kaydet, tek tuşta ───────────────────────────
const submitCredentials = async () => {
  if (!username.value.trim() || !password.value) {
    errorMsg.value = 'Kullanıcı adı ve şifre gerekli';
    return;
  }
  submitting.value = true;
  errorMsg.value = null;
  macBlocked.value = false;
  try {
    const cleanUrl = baseUrl.value.trim().replace(/\/+$/, '');
    // /save endpoint zaten önce testCredentials çağırıp sonra kaydeder
    await $fetch(`${backendUrl}/api/setup/save`, {
      method: 'POST',
      body: {
        baseUrl: cleanUrl,
        username: username.value.trim(),
        password: password.value,
      },
    });

    // İlk kurulumdaysa auto-start'ı sessizce aç (Tauri içinde)
    if (!isEdit.value && autostart.isInTauri()) {
      await autostart.refresh();
      if (autostart.enabled.value === false) {
        await autostart.enable();
      }
    }

    // Edit modunda direkt anasayfaya, yeni kurulumda done ekranına
    if (isEdit.value) {
      router.replace('/');
    } else {
      // Done step'te göstermek üzere network info + pair code çek
      await Promise.all([network.refresh(), fetchPairCode()]);
      currentStep.value = 'done';
    }
  } catch (err: any) {
    errorMsg.value = err?.data?.error || err?.message || 'Bağlantı kurulamadı';
    macBlocked.value = !!err?.data?.macBlocked;
  } finally {
    submitting.value = false;
  }
};

const goBack = () => {
  if (currentStep.value === 'credentials') currentStep.value = 'url';
  else if (currentStep.value === 'url' && !isEdit.value) currentStep.value = 'welcome';
};

const FEATURES = [
  { icon: 'clock', title: 'Anlık takip', text: 'BKDS giriş-çıkışları telefonunuza yansır' },
  { icon: 'bars', title: 'Otomatik ders hesabı', text: 'MEB ödenek için bireyin ders sayısı tek bakışta' },
  { icon: 'shield', title: 'Yerel ağ', text: 'Veri kurum dışına çıkmaz; KVKK uyumlu tasarım' },
];
const TIPS = [
  { icon: 'bell', title: 'Bildirimleri açın', text: "Yeni giriş-çıkış olduğunda haber alın. Ayarlar → Yerel bildirim'den izin verin." },
  { icon: 'rotate-cw', title: 'Otomatik çalışma', text: 'Bilgisayar açılınca uygulama kendiliğinden başlar. Tray ikonundan her zaman ulaşabilirsiniz.' },
];

const goToHome = () => router.replace('/');

// Step indicator (1/3, 2/3, 3/3) — sadece url ve credentials adımlarında
const stepNumber = computed(() => {
  if (currentStep.value === 'url') return 1;
  if (currentStep.value === 'credentials') return 2;
  return 0;
});
</script>

<template>
  <div class="min-h-screen max-w-[460px] mx-auto px-5 pt-[env(safe-area-inset-top)] pb-[calc(20px+env(safe-area-inset-bottom))] flex flex-col">
    <!-- ── Karşılama ── -->
    <main v-if="currentStep === 'welcome'" class="flex-1 flex flex-col pt-12">
      <img src="/icons/apple-touch-icon-180.png" alt="" width="72" height="72" class="w-[72px] h-[72px] rounded-card mb-6" />
      <h1 class="text-3xl font-bold">BRY Takip</h1>
      <p class="text-lg text-muted mt-1 mb-9">Kameranızı cebinizde takip edin</p>

      <ul class="space-y-5 mb-9">
        <li v-for="f in FEATURES" :key="f.title" class="flex items-start gap-4">
          <Icon :name="f.icon" :size="24" class="flex-none mt-0.5 text-brand" />
          <div>
            <p class="font-semibold">{{ f.title }}</p>
            <p class="text-sm text-muted">{{ f.text }}</p>
          </div>
        </li>
      </ul>

      <p class="card text-sm text-muted mb-6">
        Kurulum yaklaşık <strong class="text-ink">2 dakika</strong>, bir kerelik. BRY sunucu adresi ve
        giriş bilgilerinize ihtiyaç olacak.
      </p>
      <button type="button" class="btn btn-primary w-full !min-h-[52px] !text-base mt-auto" @click="currentStep = 'url'">
        Başlayalım
      </button>
    </main>

    <!-- ── Hazır ── -->
    <main v-else-if="currentStep === 'done'" class="flex-1 flex flex-col pt-12">
      <span class="w-[72px] h-[72px] rounded-card bg-brand text-brand-on grid place-items-center mb-6">
        <Icon name="check" :size="40" />
      </span>
      <h1 class="text-3xl font-bold">Hazırsınız</h1>
      <p class="text-lg text-muted mt-1 mb-7">
        BRY Takip arkaplanda çalışıyor. Verileriniz artık telefonunuzdan da görülebilir.
      </p>

      <section v-if="network.primaryUrl.value || pairCode" class="card space-y-4 mb-6">
        <h2 class="section-title">Telefonunuzu şimdi bağlayabilirsiniz</h2>
        <div v-if="network.primaryUrl.value">
          <p class="flex items-center gap-2.5 mb-2"><span class="step">1</span>Telefonun tarayıcısında bu adrese gidin</p>
          <p class="addr">{{ network.primaryUrl.value }}</p>
        </div>
        <div v-if="pairCode">
          <p class="flex items-center gap-2.5 mb-2"><span class="step">2</span>Telefonda bu kodu girin</p>
          <p class="pair-code">{{ pairCode }}</p>
        </div>
        <p class="text-sm text-muted">
          Telefon kurum WiFi'sinde olmalı. Kod 10 dakika geçerli; yenisi gerekirse Ayarlar → Cihaz eşleştirme.
        </p>
        <StatusStrip v-if="network.isWindowsTauri.value" tone="warn" icon="shield" title="Windows kullanıyorsanız">
          İlk açılışta Windows Güvenlik Duvarı <strong>"brytakip-backend ağa erişim istiyor"</strong> sorusunu
          gösterebilir. <strong>"Erişime izin ver"</strong>e tıklayın, yoksa telefon bağlanamaz.
        </StatusStrip>
      </section>

      <ul class="space-y-5 mb-8">
        <li v-for="t in TIPS" :key="t.title" class="flex items-start gap-4">
          <Icon :name="t.icon" :size="24" class="flex-none mt-0.5 text-brand" />
          <div>
            <p class="font-semibold">{{ t.title }}</p>
            <p class="text-sm text-muted">{{ t.text }}</p>
          </div>
        </li>
      </ul>
      <button type="button" class="btn btn-primary w-full !min-h-[52px] !text-base mt-auto" @click="goToHome">
        Anasayfaya git
      </button>
    </main>

    <!-- ── Adım 1 ve 2 ── -->
    <template v-else>
      <header class="pt-4 mb-6">
        <div class="flex items-center gap-1">
          <NuxtLink v-if="isEdit && currentStep === 'url'" to="/settings" class="icon-btn -ml-2.5" aria-label="İptal">
            <Icon name="arrow-left" :size="24" />
          </NuxtLink>
          <button v-else type="button" class="icon-btn -ml-2.5" aria-label="Geri" @click="goBack">
            <Icon name="arrow-left" :size="24" />
          </button>
          <p class="text-sm text-muted">{{ isEdit ? 'Düzenleme' : `Adım ${stepNumber} / 2` }}</p>
        </div>
        <div v-if="!isEdit" class="flex gap-1.5 mt-2" aria-hidden="true">
          <span v-for="n in 2" :key="n" class="h-1.5 flex-1 rounded-full" :class="n <= stepNumber ? 'bg-brand' : 'bg-surface2'" />
        </div>
      </header>

      <main v-if="currentStep === 'url'" class="flex-1 flex flex-col">
        <h1 class="text-2xl font-bold mb-2">Sunucu adresi</h1>
        <p class="text-muted mb-5">
          BRY sunucusunun yerel ağ adresini girin. Genellikle kurumdaki INNOVA cihazının IP adresidir.
        </p>
        <label for="setup-url" class="block text-sm font-semibold mb-1.5">Sunucu adresi</label>
        <input
          id="setup-url"
          v-model="baseUrl"
          type="url"
          inputmode="url"
          autocomplete="off"
          autocorrect="off"
          autocapitalize="off"
          spellcheck="false"
          placeholder="http://192.168.X.X:3000"
          class="field"
          @keyup.enter="isValidUrl && (currentStep = 'credentials')"
        />
        <StatusStrip class="mt-4 mb-6" icon="search" title="Bilmiyor musunuz?">
          Kurumdaki INNOVA cihazını teknik olarak kuran kişiden öğrenin, "BRY sunucusunun yerel ağ IP'si ve
          port'u" olarak sorun. Genellikle <strong>192.168.</strong> ile başlar, port <strong>:3000</strong>'dir.
        </StatusStrip>
        <button
          type="button"
          class="btn btn-primary w-full !min-h-[52px] !text-base mt-auto"
          :disabled="!isValidUrl"
          @click="currentStep = 'credentials'"
        >
          Devam
        </button>
      </main>

      <main v-else class="flex-1 flex flex-col">
        <h1 class="text-2xl font-bold mb-2">Giriş bilgileri</h1>
        <p class="text-muted mb-5">BRY web arayüzüne giriş yaparken kullandığınız kullanıcı adı ve şifre.</p>

        <label for="setup-user" class="block text-sm font-semibold mb-1.5">Kullanıcı adı</label>
        <input
          id="setup-user"
          v-model="username"
          type="text"
          inputmode="text"
          autocomplete="username"
          autocorrect="off"
          autocapitalize="off"
          spellcheck="false"
          placeholder="örn: 12345678-1234567"
          class="field mb-4"
        />
        <label for="setup-pass" class="block text-sm font-semibold mb-1.5">Şifre</label>
        <input
          id="setup-pass"
          v-model="password"
          type="password"
          autocomplete="current-password"
          placeholder="••••••••"
          class="field"
          @keyup.enter="submitCredentials"
        />
        <p v-if="isEdit" class="text-sm text-muted mt-1.5">Güvenlik için mevcut şifre gösterilmez. Yeniden girin.</p>

        <StatusStrip v-if="errorMsg" tone="danger" :title="errorMsg" class="mt-4">
          <template v-if="macBlocked">
            <p>Ekranda izin sorusu varsa <strong>İzin Ver</strong>'e basıp yeniden deneyin. Yoksa:</p>
            <MacNetworkSteps />
          </template>
        </StatusStrip>
        <p class="text-sm text-muted mt-4 mb-6">
          Bu bilgiler bilgisayarınızda macOS Keychain (Mac) ya da güvenli kayıtta saklanır. Kurum dışına çıkmaz.
        </p>
        <button
          type="button"
          class="btn btn-primary w-full !min-h-[52px] !text-base mt-auto"
          :disabled="submitting || !username.trim() || !password"
          @click="submitCredentials"
        >
          {{ submitting ? 'Bağlanılıyor...' : (isEdit ? 'Kaydet' : 'Bağlan ve devam') }}
        </button>
      </main>
    </template>
  </div>
</template>
