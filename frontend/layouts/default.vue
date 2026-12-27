<script setup lang="ts">
/**
 * Uygulama iskeleti: geniş ekranda solda menü, dar ekranda altta sekme çubuğu.
 * Kurulum ve eşleştirme sayfaları bunu kullanmaz (definePageMeta layout: false).
 */
interface NavItem {
  to: string;
  icon: string;
  label: string;
  /** Alt çubukta sığan kısa ad (yoksa `label`). */
  short?: string;
  /** Bu bölüme ait diğer sayfalar. */
  match: RegExp;
}

useLiveData();
useLicenseCheck();

const auth = useAuth();
const license = useLicense();
const { licenseMessage } = useBkds();
const router = useRouter();
// Hedef sayfa verisini beklerken bile basılan sekme hemen seçili görünsün
const path = computed(() => router.currentRoute.value.path);

const NAV: NavItem[] = [
  { to: '/', icon: 'clock', label: 'Bugün', match: /^\/(manuel)?$/ },
  { to: '/takvim', icon: 'calendar', label: 'Takvim', match: /^\/takvim/ },
  { to: '/istatistik', icon: 'bars', label: 'İstatistik', match: /^\/istatistik/ },
  { to: '/bireyler', icon: 'users', label: 'Bireyler', match: /^\/(bireyler|individual)/ },
  { to: '/settings', icon: 'settings', label: 'Ayarlar', match: /^\/(settings|birey-filtresi|veli-ekrani)/ },
];
// Eşleştirme kodunu yalnız bilgisayar gösterebilir
const PHONE: NavItem = {
  to: '/telefon-ekle', icon: 'phone', label: 'Telefon ekle', short: 'Telefon', match: /^\/telefon-ekle/,
};
const items = computed(() => (auth.isLocalhost() ? [...NAV, PHONE] : NAV));
const current = (item: NavItem) => (item.match.test(path.value) ? 'page' : undefined);

// Abonelik engeli. Telefonda sayfa da kaldırılır: engel kalkınca taze veriyle açılır.
// Bilgisayarda Ayarlar açık kalır, lisans oradan yenilenir.
const phoneBlocked = computed(() => !auth.isLocalhost() && licenseMessage.value !== null);
const computerBlocked = computed(
  () => auth.isLocalhost() && license.isBlocked.value && !/^\/settings\/?$/.test(path.value),
);
</script>

<template>
  <div class="min-h-screen desk:grid desk:grid-cols-[208px_minmax(0,1fr)]">
    <LicenseBlock v-if="phoneBlocked || computerBlocked" />

    <nav
      class="hidden desk:flex sticky top-0 h-screen flex-col gap-0.5 px-3 py-6 bg-surface"
      aria-label="Bölümler"
    >
      <p class="px-3 pb-5 text-xl font-bold text-brand-ink">BRY Takip</p>
      <NuxtLink
        v-for="item in items"
        :key="item.to"
        :to="item.to"
        :aria-current="current(item)"
        class="flex items-center gap-3 h-11 px-3 rounded-ctl transition-colors duration-150"
        :class="[
          current(item) ? 'bg-brand text-brand-on font-semibold' : 'text-muted hover:bg-surface2 hover:text-ink',
          item === PHONE ? 'mt-auto' : '',
        ]"
      >
        <Icon :name="item.icon" :size="21" />
        {{ item.label }}
      </NuxtLink>
    </nav>

    <div class="min-w-0 pb-[calc(88px+env(safe-area-inset-bottom))] desk:pb-10">
      <slot v-if="!phoneBlocked" />
    </div>

    <nav
      class="desk:hidden fixed inset-x-0 bottom-0 z-30 flex px-1 pt-1.5 bg-canvas border-t border-line
             pb-[max(env(safe-area-inset-bottom),6px)]"
      aria-label="Bölümler"
    >
      <NuxtLink
        v-for="item in items"
        :key="item.to"
        :to="item.to"
        :aria-current="current(item)"
        :aria-label="item.label"
        class="flex-1 min-w-0 flex flex-col items-center gap-0.5 py-1.5 rounded-ctl text-xs"
        :class="current(item) ? 'text-brand-ink font-bold' : 'text-muted'"
      >
        <Icon :name="item.icon" :size="23" />
        {{ item.short ?? item.label }}
      </NuxtLink>
    </nav>
  </div>
</template>
