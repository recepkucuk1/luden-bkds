<script setup lang="ts">
// Bağlantı durumu — header'daki noktayı tıklanınca popover gösterir.
// İçinde: WS durumu, son veri zamanı, "Yeniden bağlan" butonu, telefon için
// "aynı WiFi'de misin?" rehberi (sadece telefondan açıldığında).
//
// Kutu en yakın konumlu ataya (sayfa başlığına) göre açılır, telefonda taşmasın.

const { wsConnected, bryStatus, bryOutage, snapshot, error, fetchSnapshot, connectWs } = useBkds();
const auth = useAuth();

const { open, root } = usePopover();

// Açık duran ekranda "az önce" donup kalmasın diye 5 sn'de bir ilerler
const now = ref(Date.now());
let tickTimer: ReturnType<typeof setInterval>;
onMounted(() => {
  tickTimer = setInterval(() => (now.value = Date.now()), 5000);
});
onUnmounted(() => clearInterval(tickTimer));

const lastUpdateAgo = computed(() => {
  if (!snapshot.value?.generatedAt) return null;
  const ms = now.value - new Date(snapshot.value.generatedAt).getTime();
  const s = Math.floor(ms / 1000);
  if (s < 5) return 'az önce';
  if (s < 60) return `${s} sn önce`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} dk önce`;
  const h = Math.floor(m / 60);
  return `${h} sa önce`;
});

const reconnect = () => {
  connectWs();
  fetchSnapshot();
  open.value = false;
};

const state = computed(() =>
  connectionState({
    error: error.value,
    wsConnected: wsConnected.value,
    bryOnline: bryStatus.value.online,
  }),
);
const TONES = {
  green: 'bg-brand-soft text-brand-ink',
  amber: 'bg-warn-soft text-warn',
  red: 'bg-danger-soft text-danger',
};
const clock = computed(() =>
  new Date(now.value).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', hour12: false }),
);

const outage = computed(() =>
  bryOutage.value ? outageNotice(bryStatus.value, new Date(now.value), auth.isLocalhost()) : null,
);
const problem = computed(() => {
  if (!outage.value) return error.value;
  const { title, detail } = outage.value;
  return bryStatus.value.macBlocked ? `${title}. ${detail}` : detail;
});
</script>

<template>
  <div ref="root" class="contents">
    <button
      type="button"
      class="flex-none h-11 flex items-center"
      :aria-expanded="open"
      :aria-label="`Bağlantı durumu: ${state.label}`"
      @click="open = !open"
    >
      <span class="flex items-center gap-2 h-[34px] px-3 max-[379px]:px-2.5 rounded-full text-sm max-[379px]:text-xs font-semibold whitespace-nowrap" :class="TONES[state.tone]">
        <span class="w-2 h-2 rounded-full bg-current" />
        {{ state.label }}
        <span class="font-normal" :class="state.tone === 'green' ? '' : 'hidden sm:inline'">{{ clock }}</span>
      </span>
    </button>

    <Transition
      enter-active-class="transition duration-150 ease-out"
      enter-from-class="opacity-0 -translate-y-1"
      leave-active-class="transition duration-100 ease-in"
      leave-to-class="opacity-0 -translate-y-1"
    >
      <div
        v-if="open"
        class="absolute right-4 desk:right-6 top-full w-[300px] max-w-[calc(100vw-2rem)] z-40 bg-canvas border border-line rounded-card shadow-pop p-4 space-y-3 text-sm"
        role="dialog"
        aria-label="Bağlantı durumu"
      >
        <div>
          <p class="text-base font-bold">{{ state.label }}</p>
          <p v-if="lastUpdateAgo" class="text-muted">Son güncelleme: {{ lastUpdateAgo }}</p>
        </div>

        <div v-if="problem" class="rounded-ctl bg-danger-soft text-danger px-3 py-2.5">
          <p>{{ problem }}</p>
          <MacNetworkSteps v-if="outage?.macSteps" />
        </div>

        <!-- Telefondan açıldıysa "aynı WiFi'de misin" rehberi -->
        <ul v-if="!auth.isLocalhost() && !wsConnected" class="text-muted space-y-1 list-disc pl-5">
          <li>Kurum WiFi'sine bağlı mısınız?</li>
          <li>Kurumdaki bilgisayar açık mı?</li>
          <li>BRY Takip uygulaması çalışıyor mu?</li>
        </ul>

        <button type="button" class="btn btn-primary w-full" @click="reconnect">Yeniden bağlan</button>
      </div>
    </Transition>
  </div>
</template>
