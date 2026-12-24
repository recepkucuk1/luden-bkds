<script setup lang="ts">
/** Sıralama ve ilk giriş saati aralığı; tek düğmenin arkasında. */
import type { SortMode } from '../utils/dayView';

const sort = defineModel<SortMode>('sort', { required: true });
const from = defineModel<string>('from', { required: true }); // "HH:MM", boş = sınır yok
const to = defineModel<string>('to', { required: true });

const { open, root } = usePopover();
const hasRange = computed(() => !!from.value || !!to.value);
const changed = computed(() => hasRange.value || sort.value !== 'last');

const SORTS: Array<{ v: SortMode; label: string }> = [
  { v: 'last', label: 'Son hareket' },
  { v: 'first', label: 'İlk giriş' },
  { v: 'lessons', label: 'Ders sayısı' },
  { v: 'alpha', label: 'İsim (A-Z)' },
];
</script>

<template>
  <div ref="root" class="contents">
    <button
      type="button"
      class="icon-btn relative !w-[46px] !h-[46px]"
      :class="open || changed ? '!bg-brand-soft !text-brand-ink' : 'bg-surface'"
      :aria-expanded="open"
      :aria-label="changed ? 'Sırala ve daralt (ayarlı)' : 'Sırala ve daralt'"
      title="Sırala ve daralt"
      @click="open = !open"
    >
      <Icon name="sliders" :size="21" />
    </button>

    <div
      v-if="open"
      class="absolute right-0 top-[54px] z-10 w-[320px] max-w-full bg-canvas border border-line rounded-card shadow-pop p-4"
      role="dialog"
      aria-label="Sırala ve daralt"
    >
      <p class="text-sm text-muted mb-2">Sıralama</p>
      <div class="grid grid-cols-2 gap-1.5 mb-4">
        <button
          v-for="s in SORTS"
          :key="s.v"
          type="button"
          :aria-pressed="sort === s.v"
          class="h-11 px-3 rounded-xl text-sm text-left"
          :class="sort === s.v ? 'bg-brand text-brand-on font-semibold' : 'bg-surface hover:bg-surface2'"
          @click="sort = s.v"
        >
          {{ s.label }}
        </button>
      </div>

      <p class="text-sm text-muted mb-2">İlk giriş saati</p>
      <div class="flex items-center gap-2 text-muted">
        <input v-model="from" type="time" class="field !w-auto flex-1 min-w-0" :class="{ 'is-empty': !from }" aria-label="En erken" />
        –
        <input v-model="to" type="time" class="field !w-auto flex-1 min-w-0" :class="{ 'is-empty': !to }" aria-label="En geç" />
      </div>
      <button v-if="hasRange" type="button" class="btn btn-quiet w-full mt-2" @click="from = ''; to = ''">
        Saat aralığını temizle
      </button>
    </div>
  </div>
</template>
