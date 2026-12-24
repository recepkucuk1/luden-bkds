<script setup lang="ts">
const route = useRoute();
const { backendUrl, authHeaders } = useBkds();

interface Individual {
  uuid: string;
  full_name: string;
  identity_number: string;
  individual_type: number;
  gender: 'Erkek' | 'Kadın';
  birth_date: string | null;
  disability_code: string;
}

interface Activity {
  uuid: string;
  individual_uuid: string;
  activity_type: 'entry' | 'exit';
  activity_time: string;
  is_matched_manually: boolean;
  manual_match_similarity_score: number | null;
  roi_url: string;
}

const uuid = computed(() => route.params.uuid as string);
const showDetails = ref(false);

const { data, pending, error, refresh } = useFetch<{
  individual: Individual;
  activities: Activity[];
}>(`${backendUrl}/api/individuals/${uuid.value}/activities`, {
  key: `individual-${uuid.value}`,
  headers: authHeaders(),
});

const sortedActivities = computed(() => {
  if (!data.value?.activities) return [];
  return [...data.value.activities].sort((a, b) =>
    b.activity_time.localeCompare(a.activity_time),
  );
});

// Son aktivite içeride mi gösteriyor?
const isPresent = computed(() => {
  const last = sortedActivities.value[0];
  return last?.activity_type === 'entry';
});
</script>

<template>
  <main>
    <PageHeader back="/bireyler" back-label="Bireylere dön">
      <template #title>
        <h1 class="text-2xl desk:text-[28px] desk:leading-[36px] font-bold truncate">
          <MaskedName v-if="data?.individual" :name="data.individual.full_name" />
          <template v-else>Birey</template>
        </h1>
      </template>
      <span v-if="data?.individual" class="chip" :class="isPresent ? 'chip-brand' : 'chip-neutral'">
        {{ isPresent ? 'İçeride' : 'Dışarıda' }}
      </span>
    </PageHeader>

    <div class="page-x">
      <SkeletonRows v-if="pending" :rows="5" />

      <StatusStrip v-else-if="error" tone="danger" title="Yüklenemedi" detail="Kişi bilgileri alınamadı.">
        <template #actions>
          <button type="button" class="btn btn-outline" @click="refresh()">Tekrar dene</button>
        </template>
      </StatusStrip>

      <div v-else-if="data" class="desk:grid desk:grid-cols-[minmax(0,1fr)_minmax(0,340px)] desk:gap-8 desk:items-start">
        <IndividualCalendar :uuid="uuid" />

        <div class="mt-7 desk:mt-0 space-y-6">
          <section>
            <div class="flex items-baseline justify-between mb-2">
              <h2 class="section-title">Bugünkü hareketler</h2>
              <span class="text-sm text-muted">{{ sortedActivities.length }} kayıt</span>
            </div>
            <p v-if="sortedActivities.length === 0" class="card text-sm text-muted text-center">Bugün hareket yok</p>
            <ActivityList v-else :items="sortedActivities" :loading="false" :failed="false" />
          </section>

          <!-- Hassas bilgi: yalnız istenince görünür -->
          <section class="card !p-0 overflow-hidden">
            <button
              type="button"
              class="w-full min-h-[52px] px-4 flex items-center justify-between text-left font-semibold hover:bg-surface2"
              :aria-expanded="showDetails"
              @click="showDetails = !showDetails"
            >
              {{ showDetails ? 'Detayları gizle' : 'Detayları göster' }}
              <Icon name="chevron-down" :size="20" class="text-muted transition-transform" :class="showDetails ? 'rotate-180' : ''" />
            </button>
            <dl v-if="showDetails" class="px-4 pb-4 pt-1 space-y-2.5">
              <div class="kv"><dt class="text-muted">TC</dt><dd class="font-semibold">{{ data.individual.identity_number }}</dd></div>
              <div class="kv"><dt class="text-muted">Cinsiyet</dt><dd class="font-semibold">{{ data.individual.gender }}</dd></div>
              <div v-if="data.individual.birth_date" class="kv">
                <dt class="text-muted">Doğum</dt><dd class="font-semibold">{{ data.individual.birth_date }}</dd>
              </div>
              <div v-if="data.individual.disability_code" class="kv">
                <dt class="text-muted">Engel kodu</dt><dd class="font-semibold">{{ data.individual.disability_code }}</dd>
              </div>
              <div class="kv">
                <dt class="text-muted">Tip</dt>
                <dd class="font-semibold">{{ data.individual.individual_type === 1 ? 'Birey' : 'Personel' }}</dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
    </div>
  </main>
</template>
