<script setup lang="ts">
import { lessonsFromMinutes } from '~/composables/useLessons';
import type { SortMode } from '~/utils/dayView';

const { snapshot, loading, error, bryStatus, bryOutage, fetchSnapshot, connectWs, selectedDate, setDate } = useBkds();

// TR günü "bugün" string'i — date input max'ı + bugüne dönüş kontrolü için
const todayStr = computed(() =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' }),
);

// Seçili gün için v-model uyumlu wrapper (input type=date YYYY-MM-DD bekler)
const dateInputModel = computed({
  get: () => selectedDate.value ?? todayStr.value,
  set: (v: string) => {
    if (!v || v > todayStr.value) return; // gelecek günler engelli
    setDate(v === todayStr.value ? null : v);
  },
});

// Başlık: bugün "Bugün / 24 Aralık Perşembe", geçmişte "23 Aralık / Çarşamba"
const heading = computed(() => {
  const full = formatDayTr(dateInputModel.value);
  if (isViewingToday.value) return { title: 'Bugün', subtitle: full };
  const cut = full.lastIndexOf(' ');
  return { title: full.slice(0, cut), subtitle: full.slice(cut + 1) };
});

// Önceki/sonraki gün
function shiftDay(delta: number) {
  const cur = selectedDate.value ?? todayStr.value;
  const d = new Date(`${cur}T12:00:00+03:00`);
  d.setDate(d.getDate() + delta);
  const newDate = d.toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
  if (newDate > todayStr.value) return; // gelecek engelli
  setDate(newDate === todayStr.value ? null : newDate);
}

const isViewingToday = computed(() => selectedDate.value === null);

// Seçili günün CSV'sini indir
const { backendUrl, authHeaders } = useBkds();
const dailyDownloading = ref(false);
const dailyDownloadError = ref<string | null>(null);
async function downloadDailyCsv() {
  dailyDownloading.value = true;
  dailyDownloadError.value = null;
  try {
    const date = selectedDate.value ?? todayStr.value;
    const url = selectedDate.value
      ? `${backendUrl}/api/daily-report?date=${date}`
      : `${backendUrl}/api/daily-report`;
    const res = await fetch(url, { headers: authHeaders() });
    if (!res.ok) throw new Error(`Sunucu: ${res.status}`);
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = `bry-takip-${date}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(objUrl);
  } catch (err: any) {
    dailyDownloadError.value = err?.message ?? 'CSV indirilemedi';
  } finally {
    dailyDownloading.value = false;
  }
}
const { relative } = useFormatters();
const { autoCheckOnStartup } = useUpdater();
const license = useLicense();
const auth = useAuth();
const individualFilter = useIndividualFilter();

// Tüm akordeonların paylaştığı reactive "şu an" — her dakika tik atar
// İçerideyken süre canlı sayar
const now = useState<number>('app-now', () => Date.now());
let nowTimer: ReturnType<typeof setInterval>;
let licenseTickTimer: ReturnType<typeof setInterval>;

onMounted(() => {
  fetchSnapshot();
  connectWs();
  // Her dakika "şu an"ı güncelle — ders saati hesabı canlı kalsın
  nowTimer = setInterval(() => {
    now.value = Date.now();
  }, 60000);
  // Tauri içindeyse 5 sn sonra güncelleme kontrolü (PWA'da no-op)
  autoCheckOnStartup(5000);

  // Lisans cache'i yalnızca localhost'ta (Mac/Win Tauri app) anlamlı;
  // telefondaki PWA Mac'in proxy'si, kendi lisans state'i tutmaz
  if (auth.isLocalhost()) {
    license.loadCached();
    if (license.status.value?.key && license.shouldReverify()) {
      license.reverify().catch(() => { /* internet yoksa cache geçerli */ });
    }
    // 30 dk'da bir background reverify — admin'den iptal makul süre içinde
    // yansır, kullanıcı uygulamayı kapatıp açmasa bile.
    licenseTickTimer = setInterval(() => {
      if (license.status.value?.key && license.shouldReverify()) {
        license.reverify().catch(() => { /* sessiz */ });
      }
    }, 30 * 60 * 1000);
  }
});

onUnmounted(() => {
  if (nowTimer) clearInterval(nowTimer);
  if (licenseTickTimer) clearInterval(licenseTickTimer);
});

const onResume = () => {
  // Sayfa görünür olduğunda her zaman snapshot'ı yenile + WS'yi yeniden bağla
  fetchSnapshot();
  connectWs();  // Bu zaten eski WS'yi kapatıp yenisini kuruyor
};

const onVisibility = () => {
  if (document.visibilityState === 'visible') {
    onResume();
  }
};

onMounted(() => {
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('focus', onResume);
  window.addEventListener('pageshow', onResume);  // iOS Safari için kritik
});
onUnmounted(() => {
  document.removeEventListener('visibilitychange', onVisibility);
  window.removeEventListener('focus', onResume);
  window.removeEventListener('pageshow', onResume);
});

const presence = computed(() => snapshot.value?.presence ?? []);

type Filter = 'all' | 'student' | 'staff';

const filter = ref<Filter>('all');
const sortMode = ref<SortMode>('last');
const searchQuery = ref('');
const startTime = ref(''); // "HH:MM", boş = sınır yok
const endTime = ref('');

// ISO datetime → "HH:MM" (yerel saat) — saat aralığı karşılaştırması için
function isoToHHMM(iso: string): string {
  const d = new Date(iso);
  const h = d.getHours().toString().padStart(2, '0');
  const m = d.getMinutes().toString().padStart(2, '0');
  return `${h}:${m}`;
}

// Birey için ders sayısı (öğrenci değilse veya firstEntry yoksa -1 → sıralamada en sona).
function lessonCount(p: {
  individual: { individual_type: number };
  firstEntry: string | null;
  lastExit: string | null;
  lastActivity: { activity_time: string };
}): number {
  if (p.individual.individual_type !== 1 || !p.firstEntry) return -1;
  return lessonsFromMinutes(stayMinutes(p, snapshot.value?.isToday ? now.value : null)).lessons;
}

const filteredList = computed(() => {
  let items = presence.value;

  // Cihaz-yerel "birey filtresi" — kullanıcı sadece kendi seçtiklerini görür.
  // Boş set ise filter pass-through (tüm bireyler döner).
  items = individualFilter.applyFilter(items, (p) => p.individual.uuid);

  // Tab filtresi
  if (filter.value === 'student')
    items = items.filter((p) => p.individual.individual_type === 1);
  else if (filter.value === 'staff')
    items = items.filter((p) => p.individual.individual_type === 2);

  // İsim araması — maskeli isimlerde ilk 3 harf kurumun tanıma ipucu
  const q = searchQuery.value.trim().toUpperCase();
  if (q) {
    items = items.filter((p) => p.individual.full_name.toUpperCase().includes(q));
  }

  // Saat aralığı (ilk girişe göre)
  if (startTime.value || endTime.value) {
    items = items.filter((p) => {
      if (!p.firstEntry) return false;
      const hhmm = isoToHHMM(p.firstEntry);
      if (startTime.value && hhmm < startTime.value) return false;
      if (endTime.value && hhmm > endTime.value) return false;
      return true;
    });
  }

  // Sıralama
  return [...items].sort((a, b) => {
    switch (sortMode.value) {
      case 'first':
        // Erkenden gelen üstte (eski zaman önce); null firstEntry'ler en sona
        if (!a.firstEntry) return 1;
        if (!b.firstEntry) return -1;
        return a.firstEntry.localeCompare(b.firstEntry);
      case 'lessons':
        return lessonCount(b) - lessonCount(a);
      case 'alpha':
        return a.individual.full_name.localeCompare(b.individual.full_name, 'tr');
      case 'last':
      default:
        return b.lastActivity.activity_time.localeCompare(a.lastActivity.activity_time);
    }
  });
});

const FILTERS = computed(() => {
  // Sayılar cihazdaki birey filtresinden sonra: sekmeye basınca kaç kişi görüneceği
  const items = individualFilter.applyFilter(presence.value, (p) => p.individual.uuid);
  const count = (type: number) => items.filter((p) => p.individual.individual_type === type).length;
  return [
    { v: 'all' as const, label: 'Hepsi', count: items.length },
    { v: 'student' as const, label: 'Birey', count: count(1) },
    { v: 'staff' as const, label: 'Personel', count: count(2) },
  ];
});

// Telefonda arama düğmenin arkasında; kapanınca arama da temizlenir, liste gizlice daralmış kalmasın
const searchOpen = ref(false);
const searchField = ref<{ focus: () => void } | null>(null);
function toggleSearch() {
  searchOpen.value = !searchOpen.value;
  if (searchOpen.value) nextTick(() => searchField.value?.focus());
  else searchQuery.value = '';
}

// Geniş ekranda seçilen kişi sağ panelde. Kendiliğinden seçilmez: fotoğraflar
// ancak kullanıcı isteyince görünür.
const wide = useWide();
const selectedUuid = ref<string | null>(null);
const selectedPerson = computed(() =>
  filteredList.value.find((p) => p.individual.uuid === selectedUuid.value) ?? null,
);

const lastReadingMinutesAgo = computed(() => {
  if (!snapshot.value?.presence.length) return null;
  let latest = '';
  for (const p of snapshot.value.presence) {
    if (p.lastActivity.activity_time > latest) latest = p.lastActivity.activity_time;
  }
  if (!latest) return null;
  return Math.floor((Date.now() - new Date(latest).getTime()) / 60000);
});

const cameraWarning = computed(() => {
  // Sadece bugüne bakarken anlamlı — geçmiş günde "X dk okuma yok" hep tetiklenir
  if (selectedDate.value !== null) return null;
  const m = lastReadingMinutesAgo.value;
  if (m === null) return null;
  const h = new Date().getHours();
  if (h < 8 || h >= 20) return null;
  if (m >= 15) return `${m} dk okuma yok`;
  return null;
});

// Durum şeridi — tek öncelikli uyarı (öncelik: BRY kesintisi > veri hatası > kamera).
// Lisans/abonelik hard error'ları yukarıdaki tam ekran modalla ele alınır,
// burada tekrarlanmaz. Trial/cancel countdown banner'ları soft uyarılar
// olduğu için kendi v-if zincirinde ayrı kalır.
type StatusAction =
  | { kind: 'retry'; label: string }
  | { kind: 'link'; label: string; to: string };

interface StatusBanner {
  tone: 'danger' | 'warn';
  title: string;
  detail: string;
  actions: StatusAction[];
}

const statusBanner = computed<StatusBanner | null>(() => {
  // Geçmiş gün listesi kesintiden etkilenmez; uyarı yalnız bugüne bakarken
  if (bryOutage.value && isViewingToday.value) {
    return {
      tone: 'danger',
      title: 'BRY sunucusundan veri gelmiyor',
      detail: outageMessage(bryStatus.value.lastSuccessAt, new Date(now.value)),
      actions: [{ kind: 'retry', label: 'Tekrar dene' }],
    };
  }
  if (error.value) {
    return {
      tone: 'danger',
      title: 'Veriler yüklenemedi',
      detail: error.value,
      actions: [
        { kind: 'retry', label: 'Tekrar dene' },
        { kind: 'link', label: 'Sistem durumu', to: '/settings' },
      ],
    };
  }
  if (cameraWarning.value) {
    return {
      tone: 'warn',
      title: cameraWarning.value,
      detail: 'Kameraları kontrol et',
      actions: [],
    };
  }
  return null;
});
</script>

<template>
  <div class="wide:grid wide:grid-cols-[minmax(0,1fr)_336px]">
    <LicenseBlock />

    <main class="min-w-0">
      <PageHeader>
        <!-- Başlığın kendisi tarih seçici: görünmez tarih alanı üstünde durur -->
        <template #title>
          <label class="relative block cursor-pointer rounded-lg focus-within:outline focus-within:outline-[3px] focus-within:outline-offset-2 focus-within:outline-brand">
            <span class="flex items-center gap-1">
              <h1 class="text-2xl desk:text-[28px] desk:leading-[36px] font-bold truncate">{{ heading.title }}</h1>
              <Icon name="chevron-down" :size="19" class="flex-none text-muted" />
            </span>
            <span class="block text-sm max-[379px]:text-xs text-muted truncate">{{ heading.subtitle }}</span>
            <input
              v-model="dateInputModel"
              type="date"
              :max="todayStr"
              aria-label="Gün seç"
              class="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </label>
        </template>
        <ConnectionStatus />
        <button type="button" class="icon-btn" aria-label="Önceki gün" @click="shiftDay(-1)">
          <Icon name="chevron-left" :size="24" />
        </button>
        <button type="button" class="icon-btn -mr-2.5" :disabled="isViewingToday" aria-label="Sonraki gün" @click="shiftDay(1)">
          <Icon name="chevron-right" :size="24" />
        </button>
      </PageHeader>

      <div class="page-x">
        <LiveNotification />

        <div class="space-y-2.5">
          <UpdateBanner />

          <!-- Deneme süresi: son 3 gün. Lisans/abonelik hataları LicenseBlock'ta. -->
          <StatusStrip
            v-if="
              auth.isLocalhost()
                && license.isSubTrial.value
                && license.daysUntilTrialEnd.value !== null
                && license.daysUntilTrialEnd.value <= 3
            "
            to="/settings"
            tone="warn"
            icon="clock"
            :title="license.daysUntilTrialEnd.value === 0
              ? 'Deneme süreniz bugün bitiyor'
              : `Deneme sürenizin bitmesine ${license.daysUntilTrialEnd.value} gün kaldı`"
            detail="Aboneliği başlat: brytakip.com"
          />
          <!-- İptal edilen abonelik: dönem sonuna yaklaşma uyarısı -->
          <StatusStrip
            v-else-if="
              auth.isLocalhost()
                && license.isSubCanceled.value
                && license.daysUntilPeriodEnd.value !== null
                && license.daysUntilPeriodEnd.value <= 7
            "
            to="/settings"
            tone="warn"
            icon="clock"
            :title="`Erişim ${license.daysUntilPeriodEnd.value} gün sonra sona erecek`"
            detail="İptali geri almak için brytakip.com"
          />

          <!-- Durum şeridi: tek öncelikli uyarı (kesinti > veri hatası > kamera) -->
          <StatusStrip
            v-if="statusBanner"
            :tone="statusBanner.tone"
            :icon="statusBanner.tone === 'warn' ? 'camera' : undefined"
            :title="statusBanner.title"
            :detail="statusBanner.detail"
          >
            <template v-if="statusBanner.actions.length" #actions>
              <template v-for="a in statusBanner.actions" :key="a.label">
                <button v-if="a.kind === 'retry'" type="button" class="btn btn-outline" @click="fetchSnapshot()">
                  {{ a.label }}
                </button>
                <NuxtLink v-else :to="a.to" class="btn underline underline-offset-2">{{ a.label }}</NuxtLink>
              </template>
            </template>
          </StatusStrip>

          <!-- Geçmiş gün: kullanıcı canlı veriye bakmadığını bilsin -->
          <StatusStrip
            v-if="!isViewingToday && snapshot"
            tone="warn"
            icon="clock"
            title="Geçmiş gün"
            detail="Canlı güncelleme yok"
          >
            <template #side>
              <button type="button" class="btn btn-outline" @click="setDate(null)">Bugüne dön</button>
            </template>
          </StatusStrip>

          <!-- Birey filtresi: "neden herkes görünmüyor?" -->
          <StatusStrip
            v-if="individualFilter.isEnabled.value"
            icon="filter"
            title="Birey filtresi açık"
            :detail="`${individualFilter.selectedCount.value} birey görünüyor`"
          >
            <template #side>
              <NuxtLink to="/birey-filtresi" class="btn btn-outline">Düzenle</NuxtLink>
            </template>
          </StatusStrip>
        </div>

        <DaySummary />

        <div class="relative flex flex-wrap items-center gap-1.5">
          <SearchField
            ref="searchField"
            v-model="searchQuery"
            placeholder="İsimde ara (ilk 3 harf)"
            class="order-last w-full desk:block desk:order-none desk:w-auto desk:flex-1"
            :class="searchOpen ? '' : 'hidden'"
          />
          <SegmentedTabs v-model="filter" :options="FILTERS" label="Kişi türü" class="flex-1 desk:flex-none" />
          <button
            type="button"
            class="desk:hidden icon-btn !w-[46px] !h-[46px]"
            :class="searchOpen ? '!bg-brand-soft !text-brand-ink' : 'bg-surface'"
            :aria-expanded="searchOpen"
            aria-label="İsimde ara"
            @click="toggleSearch"
          >
            <Icon name="search" :size="21" />
          </button>
          <ListOptions v-model:sort="sortMode" v-model:from="startTime" v-model:to="endTime" />
          <button
            type="button"
            :disabled="dailyDownloading"
            class="icon-btn bg-surface !w-[46px] !h-[46px]"
            :aria-label="dailyDownloading ? 'İndiriliyor' : 'Bu günün CSV dosyasını indir'"
            :title="dailyDownloading ? 'İndiriliyor...' : 'Bu günün CSV dosyasını indir'"
            @click="downloadDailyCsv"
          >
            <Icon :name="dailyDownloading ? 'rotate-cw' : 'download'" :size="21" :class="dailyDownloading ? 'animate-spin' : ''" />
          </button>
        </div>
        <p v-if="dailyDownloadError" class="mt-2 text-sm text-danger" role="alert" :title="dailyDownloadError">
          CSV indirilemedi. Bağlantıyı kontrol edip tekrar deneyin.
        </p>

        <SkeletonRows v-if="loading && !snapshot" :rows="6" class="mt-4" />

        <template v-else-if="snapshot">
          <section>
            <h2 class="mt-4 mb-1 text-sm text-muted">
              {{ dayTitle(snapshot) }}, {{ filteredList.length }} kişi
            </h2>
            <EmptyState
              v-if="filteredList.length === 0"
              title="Bu kategoride henüz kayıt yok"
              detail="BRY kameralarınızdan ilk hareket geldiğinde burada görünecek."
            />
            <template v-else>
              <PersonRow
                v-for="p in filteredList"
                :key="`${snapshot.date}:${p.individual.uuid}`"
                :person="p"
                :date="snapshot.date"
                :is-today="snapshot.isToday"
                :panel="wide"
                :selected="selectedUuid === p.individual.uuid"
                @select="selectedUuid = p.individual.uuid"
              />
            </template>
          </section>

          <p class="text-center text-sm text-muted mt-6">
            Son güncelleme: {{ relative(snapshot.generatedAt) }}
          </p>
        </template>
      </div>
    </main>

    <aside
      v-if="wide"
      class="sticky top-0 h-screen overflow-y-auto border-l border-line px-6 py-7"
      aria-label="Kişi ayrıntısı"
    >
      <PersonPanel
        v-if="selectedPerson && snapshot"
        :key="`${snapshot.date}:${selectedPerson.individual.uuid}`"
        :person="selectedPerson"
        :date="snapshot.date"
        :is-today="snapshot.isToday"
      />
      <div v-else-if="snapshot" class="h-full grid place-items-center text-center text-muted">
        <p class="max-w-[22ch]">Ayrıntısını görmek için listeden bir kişi seçin.</p>
      </div>
    </aside>
  </div>
</template>
