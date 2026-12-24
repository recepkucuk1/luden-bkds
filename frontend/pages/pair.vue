<script setup lang="ts">
definePageMeta({
  // Pair sayfası middleware'siz; her zaman erişilebilir.
  // Token yoksa zaten buraya yönlendiriliyoruz.
  layout: false,
});

const { setToken } = useAuth();
const { backendUrl } = useBkds();
const router = useRouter();
const route = useRoute();

const code = ref('');
const status = ref<'idle' | 'submitting' | 'error'>('idle');
const errorMsg = ref<string | null>(null);

// QR kodla geldiyse ?code=XXXXXX query'sini auto-fill et + auto-submit
onMounted(() => {
  const q = String(route.query.code ?? '').replace(/\D/g, '').slice(0, 6);
  if (q.length === 6) {
    code.value = q;
    // Bir tick sonra submit — DOM ve auth state'in hazır olması için
    nextTick(() => { void submit(); });
  }
});

const onInput = (e: Event) => {
  // Sadece rakam, max 6 hane
  const v = (e.target as HTMLInputElement).value.replace(/\D/g, '').slice(0, 6);
  code.value = v;
};

const submit = async () => {
  if (code.value.length !== 6) {
    errorMsg.value = '6 haneli kodu girin';
    return;
  }
  status.value = 'submitting';
  errorMsg.value = null;
  try {
    const r = await $fetch<{ ok: boolean; token: string }>(
      `${backendUrl}/api/auth/pair`,
      { method: 'POST', body: { code: code.value } },
    );
    setToken(r.token);
    router.replace('/');
  } catch (err: any) {
    status.value = 'error';
    errorMsg.value = err?.data?.error || 'Kod doğrulanamadı';
    code.value = '';
  } finally {
    if (status.value !== 'error') status.value = 'idle';
  }
};
</script>

<template>
  <div class="min-h-screen">
    <!-- iPhone'da saat ve pil beyaz yazılır; arkası koyu olmalı -->
    <div class="h-[env(safe-area-inset-top)] bg-brand-deep" />
    <main class="max-w-[420px] mx-auto px-5 pt-12 pb-10">
      <img src="/icons/apple-touch-icon-180.png" alt="" width="64" height="64" class="w-16 h-16 rounded-card mb-6" />
      <h1 class="text-3xl font-bold mb-2">Kodu girin</h1>
      <p class="text-muted mb-7">
        Bilgisayardaki BRY Takip uygulamasının ayarlar ekranında gösterilen 6 haneli kodu girin.
        Bu telefon kuruma kayıtlı olur, bir daha sormayız.
      </p>

      <form class="space-y-3" @submit.prevent="submit">
        <input
          :value="code"
          type="tel"
          inputmode="numeric"
          pattern="[0-9]*"
          autocomplete="off"
          autocorrect="off"
          autocapitalize="off"
          maxlength="6"
          placeholder="000000"
          aria-label="6 haneli kod"
          class="field !h-[76px] !px-0 !pl-[0.3em] !text-[36px] text-center font-bold tracking-[0.3em] placeholder:opacity-40"
          @input="onInput"
        />
        <StatusStrip v-if="errorMsg" tone="danger" :title="errorMsg" />
        <button type="submit" class="btn btn-primary w-full !min-h-[52px] !text-base" :disabled="code.length !== 6 || status === 'submitting'">
          {{ status === 'submitting' ? 'Doğrulanıyor...' : 'Eşleştir' }}
        </button>
      </form>

      <div class="card mt-8 text-sm">
        <p class="font-semibold mb-1">Kod nereden alınır?</p>
        <p class="text-muted">
          Bilgisayardaki BRY Takip uygulamasını açın → Ayarlar → "Cihaz eşleştirme" bölümünde
          6 haneli kod görünür. Kod 10 dakikada bir otomatik yenilenir.
        </p>
      </div>
    </main>
  </div>
</template>
