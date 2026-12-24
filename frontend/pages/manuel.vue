<script setup lang="ts">
/**
 * Manuel eşleşmeler listesi.
 *
 * Kamera bir yüzü tanırken emin olamadığında manuel eşleştirme yapar
 * (BRY arka uçtaki algoritma + manuel onay). Bu sayfa o gün manuel
 * eşleştirilen tüm aktiviteleri benzerlik skorlarıyla birlikte listeler.
 *
 * Düşük skorlu olanlar (özellikle <%70) gözle doğrulanmaya değer.
 */
const { backendUrl, authHeaders, selectedDate } = useBkds();
const { toTime } = useFormatters();

interface ManualMatch {
  activity: {
    uuid: string;
    individual_uuid: string;
    activity_type: 'entry' | 'exit';
    activity_time: string;
    is_matched_manually: boolean;
    manual_match_similarity_score: number | null;
    roi_url: string;
  };
  individual: {
    uuid: string;
    full_name: string;
  };
}

interface ManualMatchesResponse {
  date: string;
  isToday: boolean;
  matches: ManualMatch[];
}

// await yok: veri gelene kadar sayfa açılır, iskelet görünür
const { data, pending, error, refresh } = useFetch<ManualMatchesResponse>(
  () => {
    const d = selectedDate.value;
    return `${backendUrl}/api/manual-matches${d ? `?date=${d}` : ''}`;
  },
  {
    headers: authHeaders(),
    // Tarih değişirse otomatik yenile
    watch: [selectedDate],
  },
);

function scoreClass(score: number | null): string {
  if (score === null) return 'chip-neutral';
  if (score >= 90) return 'chip-brand';
  if (score >= 70) return 'chip-warn';
  return 'chip-danger';
}

const subtitle = computed(() => {
  if (!data.value) return pending.value ? 'Yükleniyor...' : undefined;
  const count = `${data.value.matches?.length ?? 0} kayıt`;
  return !data.value.isToday ? `${count}, ${formatDayTr(data.value.date)}` : count;
});
</script>

<template>
  <main>
    <PageHeader back="/" back-label="Ana ekrana dön" title="Manuel eşleşmeler" :subtitle="subtitle" />

    <div class="page-x">
      <StatusStrip tone="info" icon="camera" class="mb-4">
        Kamera bir yüzü tanırken emin olamadığında manuel eşleştirme yapılır.
        Düşük benzerlik skorlu (özellikle <strong>%70 altı</strong>) hareketler gözle doğrulanmaya değer.
      </StatusStrip>

      <SkeletonRows v-if="pending" :rows="5" />

      <StatusStrip v-else-if="error" tone="danger" title="Yüklenemedi" detail="Manuel eşleşmeler alınamadı.">
        <template #actions>
          <button type="button" class="btn btn-outline" @click="refresh()">Tekrar dene</button>
        </template>
      </StatusStrip>

      <EmptyState
        v-else-if="!data?.matches?.length"
        icon="check"
        title="Manuel eşleşme yok"
        detail="Kamera bütün hareketleri kendisi tanıdı, gözle doğrulama gerekmiyor."
      />

      <ul v-else class="desk:grid desk:grid-cols-2 desk:gap-x-8">
        <li v-for="m in data.matches" :key="m.activity.uuid" class="border-b border-line">
          <NuxtLink
            :to="`/individual/${m.individual.uuid}`"
            class="flex items-center gap-3 min-h-[58px] py-2 desk:px-2 desk:rounded-xl desk:hover:bg-surface"
          >
            <span class="flex-1 min-w-0">
              <span class="block truncate text-lg font-semibold"><MaskedName :name="m.individual.full_name" /></span>
              <span class="flex items-center gap-1 text-sm text-muted">
                <Icon :name="m.activity.activity_type === 'entry' ? 'arrow-down-right' : 'arrow-up-right'" :size="16" />
                {{ m.activity.activity_type === 'entry' ? 'Giriş' : 'Çıkış' }}, {{ toTime(m.activity.activity_time) }}
              </span>
            </span>
            <span class="chip" :class="scoreClass(m.activity.manual_match_similarity_score)">
              {{ m.activity.manual_match_similarity_score === null
                ? 'skor yok'
                : `%${Math.round(m.activity.manual_match_similarity_score)} benzer` }}
            </span>
          </NuxtLink>
        </li>
      </ul>
    </div>
  </main>
</template>
