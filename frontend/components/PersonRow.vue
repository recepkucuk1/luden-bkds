<script setup lang="ts">
import type { PresenceItem } from '../composables/usePersonDay';

/**
 * Listedeki kişi. Telefonda iki satır ve altında cetvel; geniş ekranda tablo satırı.
 * `panel` açıkken tıklama sağ paneli seçer, değilse hareketler satırın altında açılır.
 */
const props = defineProps<{
  person: PresenceItem;
  date: string;
  isToday: boolean;
  panel: boolean;
  selected: boolean;
}>();
const emit = defineEmits<{ select: [] }>();

const { inside, minutes, lesson, lessonClock, soon, times, duration, singleReading, next } = usePersonDay(props);

const isOpen = ref(false);
const expanded = computed(() => isOpen.value && !props.panel);
const { items, loading, failed, load } = useDayActivities(props, () => expanded.value);

const onClick = () => {
  if (props.panel) emit('select');
  else isOpen.value = !isOpen.value;
};
</script>

<template>
  <article class="border-b border-line">
    <button
      type="button"
      class="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 py-3 text-left
             desk:grid-cols-[minmax(108px,1.3fr)_172px_minmax(56px,1fr)_52px_132px] desk:items-center
             desk:h-[54px] desk:py-0 desk:px-2.5 desk:rounded-xl desk:hover:bg-surface"
      :class="selected && panel ? 'row-selected' : ''"
      :aria-expanded="panel ? undefined : expanded"
      :aria-pressed="panel ? selected : undefined"
      @click="onClick"
    >
      <span class="truncate text-lg font-semibold">
        <MaskedName :name="person.individual.full_name" />
      </span>

      <span
        class="text-right text-lg whitespace-nowrap desk:order-3"
        :class="lesson?.lessons ? 'font-bold' : 'text-muted'"
      >{{ lesson ? `${lesson.lessons} ders` : '' }}</span>

      <span class="truncate text-sm text-muted desk:order-1">
        {{ times }}<template v-if="inside">, <span class="font-semibold text-brand-ink">içeride</span> {{ duration }}</template><template
          v-else-if="singleReading">, tek okuma</template><template v-else-if="person.firstEntry">, {{ duration }}</template>
      </span>

      <span
        class="text-right text-sm whitespace-nowrap desk:order-4"
        :class="soon ? 'soon-tag justify-self-end' : 'text-muted'"
      >{{ next }}</span>

      <LessonRuler
        v-if="lesson"
        :minutes="minutes"
        :inside="inside"
        :soon="soon"
        :clock="lessonClock"
        class="col-span-full mt-1.5 desk:col-span-1 desk:mt-0 desk:order-2"
      />
      <span v-else class="hidden desk:block desk:order-2" />
    </button>

    <div v-if="expanded" class="pb-3 desk:px-2.5">
      <KeepCounting :person="person" :is-today="isToday" class="mb-2" />
      <ActivityList :items="items" :loading="loading" :failed="failed" @retry="load" />
      <NuxtLink
        :to="`/individual/${person.individual.uuid}`"
        class="inline-flex items-center gap-1 min-h-[44px] text-sm font-semibold text-brand-ink"
      >
        Tüm bilgiler<Icon name="chevron-right" :size="17" />
      </NuxtLink>
    </div>
  </article>
</template>
