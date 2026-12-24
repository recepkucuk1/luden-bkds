<script setup lang="ts">
/**
 * Birey filtresi — kullanıcı sadece görmek istediği bireyleri seçer.
 *
 * Seçim localStorage'a kaydedilir (her cihaz/telefon kendi seçimi).
 * Boş seçim = filtre kapalı (varsayılan), tüm bireyler görünür.
 */

interface CatalogEntry {
  individual: {
    uuid: string;
    full_name: string;
    individual_type: number; // 1 = öğrenci, 2 = personel
  };
}

const { backendUrl, authHeaders } = useBkds();
const filter = useIndividualFilter();

const { data, pending, error } = useAsyncData(
  'birey-filtresi-catalog',
  () => $fetch<{ individuals: CatalogEntry[] }>(
    `${backendUrl}/api/individuals-catalog`,
    { headers: authHeaders() },
  ),
);

const searchQuery = ref('');
const showOnlySelected = ref(false);

// 1 = öğrenci, 2 = personel — sadece öğrenciler ve personel ayrımı için tab
const tab = ref<'all' | 'student' | 'staff'>('all');
const TABS = [
  { v: 'all' as const, label: 'Hepsi' },
  { v: 'student' as const, label: 'Birey' },
  { v: 'staff' as const, label: 'Personel' },
];

const filteredList = computed(() => {
  const items = data.value?.individuals ?? [];
  let out = [...items];

  if (tab.value === 'student') out = out.filter((e) => e.individual.individual_type === 1);
  else if (tab.value === 'staff') out = out.filter((e) => e.individual.individual_type === 2);

  const q = searchQuery.value.trim().toUpperCase();
  if (q) out = out.filter((e) => e.individual.full_name.toUpperCase().includes(q));

  if (showOnlySelected.value) {
    out = out.filter((e) => filter.isSelected(e.individual.uuid));
  }

  // Alfabetik sıralama
  out.sort((a, b) => a.individual.full_name.localeCompare(b.individual.full_name, 'tr'));
  return out;
});

const totalCount = computed(() => data.value?.individuals.length ?? 0);

function selectAllVisible() {
  const visible = filteredList.value.map((e) => e.individual.uuid);
  const next = new Set([...filter.selectedUuids.value, ...visible]);
  filter.setAll(Array.from(next));
}

function clearAll() {
  if (!confirm('Tüm seçimler temizlenecek (filtre kapanır, herkes görünür). Devam?')) return;
  filter.clear();
}
</script>

<template>
  <main>
    <PageHeader
      back="/settings"
      back-label="Ayarlara dön"
      title="Birey filtresi"
      :subtitle="`${filter.selectedCount.value} / ${totalCount} seçili`"
    />

    <div class="page-x">
      <StatusStrip icon="filter" class="mb-4">
        Sadece görmek istediğin bireyleri işaretle.
        <strong>Hiç seçim yapmazsan filtre kapalı kalır, herkes görünür.</strong>
        Bu seçim sadece bu cihazda saklanır, diğer telefonlar etkilenmez.
      </StatusStrip>

      <div class="flex flex-wrap items-center gap-1.5">
        <SearchField v-model="searchQuery" placeholder="İsimde ara" class="w-full desk:w-auto desk:flex-1" />
        <SegmentedTabs v-model="tab" :options="TABS" label="Kişi türü" class="flex-1 desk:flex-none" />
        <button
          type="button"
          class="btn !min-h-[46px]"
          :class="showOnlySelected ? 'bg-brand-soft text-brand-ink' : 'bg-surface text-ink hover:bg-surface2'"
          :aria-pressed="showOnlySelected"
          @click="showOnlySelected = !showOnlySelected"
        >
          Seçili
        </button>
      </div>

      <div class="flex flex-wrap gap-1.5 mt-2.5 mb-2">
        <button type="button" class="btn btn-quiet" @click="selectAllVisible">
          Görünenleri ekle ({{ filteredList.length }})
        </button>
        <button type="button" :disabled="!filter.isEnabled.value" class="btn btn-danger" @click="clearAll">
          Tümünü temizle
        </button>
      </div>

      <SkeletonRows v-if="pending" :rows="6" />

      <StatusStrip v-else-if="error" tone="danger" title="Birey listesi yüklenemedi" detail="Bağlantını kontrol et." />

      <EmptyState
        v-else-if="filteredList.length === 0"
        :title="showOnlySelected ? 'Hiç seçimin yok' : 'Sonuç bulunamadı'"
      />

      <div v-else class="desk:grid desk:grid-cols-2 desk:gap-x-8">
        <label
          v-for="entry in filteredList"
          :key="entry.individual.uuid"
          class="flex items-center gap-3.5 min-h-[56px] py-2 desk:px-2 border-b border-line cursor-pointer desk:hover:bg-surface"
        >
          <input
            type="checkbox"
            :checked="filter.isSelected(entry.individual.uuid)"
            class="w-[22px] h-[22px] flex-none accent-brand cursor-pointer"
            @change="filter.toggle(entry.individual.uuid)"
          />
          <span class="flex-1 min-w-0 truncate text-lg" :class="filter.isSelected(entry.individual.uuid) ? 'font-semibold' : ''">
            <MaskedName :name="entry.individual.full_name" />
          </span>
          <span class="text-sm text-muted">{{ entry.individual.individual_type === 1 ? 'Birey' : 'Personel' }}</span>
        </label>
      </div>
    </div>
  </main>
</template>
