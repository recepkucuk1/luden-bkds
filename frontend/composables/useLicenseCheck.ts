/**
 * Lisansı arka planda kontrol eder; ortak iskelet (layouts/default.vue) bir kez
 * başlatır, hangi sayfa açık olursa olsun çalışır. Siteye her seferinde sorulmaz:
 * zamanı geldi mi kararı utils/license.ts'tedir.
 * Pencere gizliyken de çalışması tauri.conf.json'daki `backgroundThrottling`
 * ayarına bağlı; o olmazsa macOS gizli pencereyi tamamen uyutur.
 *
 * Yalnız bilgisayarda: telefonda lisans durumu tutulmaz, kararı arka uç verir.
 */
const CHECK_INTERVAL_MS = 5 * 60 * 1000;

export const useLicenseCheck = () => {
  const auth = useAuth();
  const license = useLicense();
  let timer: ReturnType<typeof setInterval> | undefined;

  const check = () => {
    if (license.verifying.value) return;
    license.reverify().catch(() => { /* sonraki kontrolde yeniden denenir */ });
  };
  // Ödeme tarayıcıda yapılır; uygulamaya dönünce engel beklemeden kalksın
  const onVisibility = () => {
    if (document.visibilityState === 'visible') check();
  };

  onMounted(() => {
    if (!auth.isLocalhost()) return;
    license.loadCached();
    check();
    timer = setInterval(check, CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', check);
  });
  onUnmounted(() => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('focus', check);
  });
};
