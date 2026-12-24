<script setup lang="ts">
const { lastNotification } = useBkds();
const { toTime } = useFormatters();
</script>

<template>
  <div aria-live="polite">
    <Transition
      enter-active-class="transition duration-200 ease-out"
      enter-from-class="-translate-y-2 opacity-0"
      leave-active-class="transition duration-150 ease-in"
      leave-to-class="-translate-y-2 opacity-0"
    >
      <div
        v-if="lastNotification"
        class="mb-2.5 rounded-card px-4 py-3 flex items-center gap-3"
        :class="lastNotification.type === 'giriş' ? 'bg-brand text-brand-on' : 'bg-surface2 text-ink'"
      >
        <Icon :name="lastNotification.type === 'giriş' ? 'arrow-down-right' : 'arrow-up-right'" :size="22" class="flex-none" />
        <p class="flex-1 min-w-0 truncate font-semibold">
          <MaskedName :name="lastNotification.name" /> {{ lastNotification.type }} yaptı
        </p>
        <p class="flex-none text-sm">{{ toTime(lastNotification.time) }}</p>
      </div>
    </Transition>
  </div>
</template>
