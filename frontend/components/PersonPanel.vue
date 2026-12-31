<script setup lang="ts">
import type { PresenceItem } from '../composables/usePersonDay';
import { LESSON_THRESHOLDS } from '../composables/useLessons';

/** Geniş ekranda sağ panel: seçilen kişinin günü. Kişi ya da gün değişince yeniden kurulur (:key). */
const props = defineProps<{ person: PresenceItem; date: string; isToday: boolean }>();
const { inside, minutes, lesson, lessonClock, soon, times, duration, singleReading, next } = usePersonDay(props);

const ready = ref(false);
onMounted(() => (ready.value = true));
const { items, loading, failed, load } = useDayActivities(props, () => ready.value);
</script>

<template>
  <div>
    <h2 class="text-2xl font-bold truncate"><MaskedName :name="person.individual.full_name" /></h2>
    <p class="text-muted mb-6">
      {{ times }}<template v-if="inside">, <span class="font-semibold text-brand-ink">içeride</span> {{ duration }}</template><template
        v-else-if="singleReading">, tek okuma</template><template v-else-if="person.firstEntry">, {{ duration }}</template>
    </p>

    <section v-if="lesson" class="mb-7">
      <p class="text-[64px] leading-[0.95] font-bold tracking-tight">
        {{ lesson.lessons }}<span class="ml-1.5 text-2xl tracking-normal">ders</span>
      </p>
      <p class="mt-1.5 mb-4"><span :class="soon ? 'soon-tag' : 'text-muted'">{{ next }}</span></p>
      <LessonRuler :minutes="minutes" :inside="inside" :soon="soon" size="lg" :clock="lessonClock" />
      <div v-if="!lessonClock" class="grid grid-cols-[40fr_50fr_50fr] gap-[3px] mt-1.5 text-xs text-muted text-right">
        <span v-for="limit in LESSON_THRESHOLDS" :key="limit">{{ limit }} dk</span>
      </div>
      <KeepCounting :person="person" :is-today="isToday" class="mt-4" />
    </section>
    <p v-else class="mb-6 text-muted">{{ next }}</p>

    <h3 class="font-bold mb-1.5">Hareketler</h3>
    <ActivityList :items="items" :loading="loading" :failed="failed" @retry="load" />
    <NuxtLink
      :to="`/individual/${person.individual.uuid}`"
      class="inline-flex items-center gap-1 min-h-[44px] mt-1 text-sm font-semibold text-brand-ink"
    >
      Tüm bilgiler<Icon name="chevron-right" :size="17" />
    </NuxtLink>
  </div>
</template>
