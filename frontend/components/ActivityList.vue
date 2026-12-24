<script setup lang="ts">
import type { DayActivity } from '../composables/usePersonDay';

/** Bir günün giriş-çıkış hareketleri: fotoğraf, tür, saat. */
defineProps<{ items: DayActivity[]; loading: boolean; failed: boolean }>();
defineEmits<{ retry: [] }>();

const { photoUrl } = useBkds();
const { toTime } = useFormatters();

const manualNote = (a: DayActivity) =>
  a.manual_match_similarity_score === null
    ? 'manuel eşleşti'
    : `manuel eşleşti, %${Math.round(a.manual_match_similarity_score)} benzer`;
</script>

<template>
  <SkeletonRows v-if="loading" :rows="2" />

  <p v-else-if="failed" class="text-sm text-danger" role="alert">
    Hareketler yüklenemedi.
    <button type="button" class="link min-h-[44px] px-1 !text-danger" @click="$emit('retry')">Tekrar dene</button>
  </p>

  <p v-else-if="items.length === 0" class="text-sm text-muted py-2">Hareket kaydı yok</p>

  <ul v-else class="space-y-1">
    <li v-for="a in items" :key="a.uuid" class="flex items-center gap-3 py-1">
      <img
        v-if="a.roi_url"
        :src="photoUrl(a.roi_url)"
        alt=""
        class="w-11 h-11 rounded-xl object-cover bg-surface2 flex-none"
        loading="lazy"
      />
      <span v-else class="w-11 h-11 rounded-xl bg-surface2 text-muted grid place-items-center flex-none">
        <Icon name="user" :size="20" />
      </span>
      <div class="flex-1 min-w-0">
        <p class="flex items-center gap-1.5" :class="a.activity_type === 'entry' ? 'text-brand-ink font-semibold' : ''">
          <Icon :name="a.activity_type === 'entry' ? 'arrow-down-right' : 'arrow-up-right'" :size="17" />
          {{ a.activity_type === 'entry' ? 'Giriş' : 'Çıkış' }}
        </p>
        <p v-if="a.is_matched_manually" class="text-sm text-muted">{{ manualNote(a) }}</p>
      </div>
      <time class="font-semibold">{{ toTime(a.activity_time) }}</time>
    </li>
  </ul>
</template>
