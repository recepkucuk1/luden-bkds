<script setup lang="ts">
/**
 * Bireyler kataloğu — kuruma kayıtlı tüm bireyler + yokluk takibi.
 *
 * Son 7 gün içinde görülmemiş öğrenciler dikkat çekecek şekilde işaretlenir.
 * INNOVA list endpoint'i (/api/activities/bkmsy-individuals/) gerekiyor;
 * sunucu erişemezse hata mesajı.
 */
const { backendUrl, authHeaders } = useBkds();
const individualFilter = useIndividualFilter();

interface Individual {
  uuid: string;
  full_name: string;
  identity_number: string;
  individual_type: number;
  gender: 'Erkek' | 'Kadın';
  birth_date: string | null;
}

interface CatalogEntry {
  individual: Individual;
  lastSeen: string | null;
}

interface CatalogResponse {
  totalCount: number;
  lookBackDays: number;
  individuals: CatalogEntry[];
}

// await yok: veri gelene kadar sayfa açılır, iskelet görünür
const { data, pending, error, refresh } = useFetch<CatalogResponse>(
  () => `${backendUrl}/api/individuals-catalog`,
  { headers: authHeaders() },
);

// Filtreleme
const searchQuery = ref('');
type Filter = 'all' | 'present' | 'absent';
const filter = ref<Filter>('all');

// Sıralama
type SortMode = 'alpha' | 'recent' | 'absent';
const sortMode = ref<SortMode>('alpha');

// TR takvim günü bazlı gün farkı — saat dilimi 24-saat blok değil, CALENDAR günü.
// Bug: dün 14:00 → bugün 10:00 = 20 saat = 0.83 gün → Math.floor=0 → "Bugün"
// dönüyordu. Calendar günler farklı olduğu için "Dün" demesi gerekir.
function daysSince(iso: string): number {
  const trNow = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
  const trWhen = new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
  const diffMs = new Date(trNow).getTime() - new Date(trWhen).getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

function lastSeenLabel(lastSeen: string | null, lookBackDays: number): {
  text: string;
  tone: 'green' | 'gray' | 'amber' | 'red';
} {
  if (!lastSeen) {
    return { text: `${lookBackDays}+ gündür yok`, tone: 'red' };
  }
  const d = daysSince(lastSeen);
  if (d === 0) return { text: 'Bugün', tone: 'green' };
  if (d === 1) return { text: 'Dün', tone: 'gray' };
  if (d < 7) return { text: `${d} gün önce`, tone: 'gray' };
  return { text: `${d} gün önce`, tone: 'amber' };
}

const TONE_CHIPS = { green: 'chip-brand', gray: 'chip-neutral', amber: 'chip-warn', red: 'chip-danger' };

const FILTERS = [
  { v: 'all' as const, label: 'Tümü' },
  { v: 'present' as const, label: 'Geldi' },
  { v: 'absent' as const, label: 'Gelmedi' },
];

const filteredList = computed(() => {
  const items = data.value?.individuals ?? [];
  let out = items;

  // Cihaz-yerel birey filtresi (boş set ise hepsi)
  out = individualFilter.applyFilter(out, (e) => e.individual.uuid);

  // İsim araması
  const q = searchQuery.value.trim().toUpperCase();
  if (q) {
    out = out.filter((e) => e.individual.full_name.toUpperCase().includes(q));
  }

  // Yokluk filtresi
  if (filter.value === 'present') {
    out = out.filter((e) => e.lastSeen && daysSince(e.lastSeen) <= 7);
  } else if (filter.value === 'absent') {
    out = out.filter((e) => !e.lastSeen || daysSince(e.lastSeen) > 7);
  }

  return [...out].sort((a, b) => {
    switch (sortMode.value) {
      case 'recent': {
        // En son gelen üstte; hiç görülmeyenler en sona
        if (!a.lastSeen && !b.lastSeen) return 0;
        if (!a.lastSeen) return 1;
        if (!b.lastSeen) return -1;
        return b.lastSeen.localeCompare(a.lastSeen);
      }
      case 'absent': {
        // En uzun süre yok olanlar üstte; hiç görülmeyenler en başta
        if (!a.lastSeen && !b.lastSeen) return 0;
        if (!a.lastSeen) return -1;
        if (!b.lastSeen) return 1;
        return a.lastSeen.localeCompare(b.lastSeen);
      }
      case 'alpha':
      default:
        return a.individual.full_name.localeCompare(b.individual.full_name, 'tr');
    }
  });
});

const stats = computed(() => {
  const items = data.value?.individuals ?? [];
  let present = 0;
  let absent = 0;
  for (const e of items) {
    if (e.lastSeen && daysSince(e.lastSeen) <= 7) present++;
    else absent++;
  }
  return { present, absent, total: items.length };
});

// MEB raporu için aylık CSV indir
const downloading = ref(false);
const downloadError = ref<string | null>(null);
async function downloadMonthlyCsv() {
  downloading.value = true;
  downloadError.value = null;
  try {
    const month = new Date()
      .toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' })
      .slice(0, 7);
    const res = await fetch(`${backendUrl}/api/monthly-report?month=${month}`, {
      headers: authHeaders(),
    });
    if (!res.ok) throw new Error(`Sunucu: ${res.status}`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bry-takip-${month}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch (err: any) {
    downloadError.value = err?.message ?? 'CSV indirilemedi';
  } finally {
    downloading.value = false;
  }
}
</script>

<template>
  <main>
    <PageHeader title="Bireyler" :subtitle="data ? `${data.totalCount} kayıtlı` : pending ? 'Yükleniyor...' : undefined">
      <button
        type="button"
        :disabled="downloading"
        class="btn btn-quiet"
        aria-label="Bu ayı CSV olarak indir"
        @click="downloadMonthlyCsv"
      >
        <Icon name="download" :size="19" />
        <template v-if="downloading">Hazırlanıyor...</template>
        <template v-else>
          <span class="desk:hidden">Ay CSV</span>
          <span class="hidden desk:inline">Bu ayı CSV olarak indir</span>
        </template>
      </button>
    </PageHeader>

    <div class="page-x">
      <p v-if="downloadError" class="mb-3 text-sm text-danger" role="alert" :title="downloadError">CSV indirilemedi. Bağlantıyı kontrol edip tekrar deneyin.</p>

      <template v-if="data">
        <section class="flex items-end gap-7 desk:gap-9 pt-2" aria-label="Kayıt özeti">
          <p>
            <b class="block text-3xl leading-none">{{ stats.total }}</b>
            <span class="text-sm text-muted">toplam</span>
          </p>
          <p>
            <b class="block text-3xl leading-none text-brand">{{ stats.present }}</b>
            <span class="text-sm text-muted">son 7 günde geldi</span>
          </p>
          <p>
            <b class="block text-3xl leading-none text-warn">{{ stats.absent }}</b>
            <span class="text-sm text-muted">7+ gün yok</span>
          </p>
        </section>
        <p class="mt-3 text-sm text-muted">
          Son {{ data.lookBackDays }} gün tarandı. "{{ data.lookBackDays }}+ gündür yok" yazanlar bu sürede hiç görülmedi.
        </p>
      </template>

      <div class="mt-4 flex flex-wrap items-center gap-1.5">
        <SearchField v-model="searchQuery" placeholder="İsimde ara (ilk 3 harf)" class="w-full desk:w-auto desk:flex-1" />
        <SegmentedTabs v-model="filter" :options="FILTERS" label="Geldi mi" class="flex-1 desk:flex-none" />
        <div class="relative flex-none">
          <select v-model="sortMode" class="field appearance-none !text-sm !pr-9" aria-label="Sıralama">
            <option value="alpha">İsim (A-Z)</option>
            <option value="recent">Son gelen</option>
            <option value="absent">En uzun yok</option>
          </select>
          <Icon name="chevron-down" :size="17" class="absolute right-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
        </div>
      </div>

      <SkeletonRows v-if="pending" :rows="8" class="mt-4" />

      <StatusStrip
        v-else-if="error"
        tone="danger"
        title="Bireyler listesi alınamadı"
        detail="BRY sunucusu bu listeyi vermiyor olabilir ya da bağlantı sorunu var."
        class="mt-4"
      >
        <template #actions>
          <button type="button" class="btn btn-outline" @click="refresh()">Tekrar dene</button>
        </template>
      </StatusStrip>

      <EmptyState
        v-else-if="filteredList.length === 0"
        title="Eşleşen birey yok"
        detail="Arama veya filtreyi gevşetin."
        class="mt-4"
      />

      <ul v-else class="mt-3 desk:grid desk:grid-cols-2 desk:gap-x-8">
        <li v-for="entry in filteredList" :key="entry.individual.uuid" class="border-b border-line">
          <NuxtLink
            :to="`/individual/${entry.individual.uuid}`"
            class="flex items-center gap-3 min-h-[58px] py-2 desk:px-2 desk:rounded-xl desk:hover:bg-surface"
          >
            <span class="flex-1 min-w-0">
              <span class="block truncate text-lg font-semibold"><MaskedName :name="entry.individual.full_name" /></span>
              <span class="block text-sm text-muted">{{ entry.individual.individual_type === 1 ? 'Birey' : 'Personel' }}</span>
            </span>
            <span class="chip" :class="TONE_CHIPS[lastSeenLabel(entry.lastSeen, data?.lookBackDays ?? 7).tone]">
              {{ lastSeenLabel(entry.lastSeen, data?.lookBackDays ?? 7).text }}
            </span>
          </NuxtLink>
        </li>
      </ul>
    </div>
  </main>
</template>
