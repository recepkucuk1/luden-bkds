/**
 * Canlı veri: günün listesi, bilgisayarla açık bağlantı ve ortak "şu an".
 *
 * Ortak iskelet (layouts/default.vue) bir kez başlatır; hangi sayfa doğrudan
 * açılırsa açılsın veri gelir, sayfa değişince bağlantı kopmaz. Kurulum ve
 * eşleştirme sayfaları iskeleti kullanmadığı için orada bağlantı kurulmaz.
 */
export const useLiveData = () => {
  const { fetchSnapshot, connectWs } = useBkds();
  // Her dakika ilerler: içeridekilerin süresi ve ders sayısı canlı kalsın
  const now = useState<number>('app-now', () => Date.now());
  let timer: ReturnType<typeof setInterval>;

  const refresh = () => {
    now.value = Date.now();
    fetchSnapshot();
    connectWs(); // eski bağlantıyı kapatıp yenisini kurar
  };
  const onVisibility = () => {
    if (document.visibilityState === 'visible') refresh();
  };

  onMounted(() => {
    refresh();
    timer = setInterval(() => (now.value = Date.now()), 60_000);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh); // iOS Safari için kritik
  });
  onUnmounted(() => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('focus', refresh);
    window.removeEventListener('pageshow', refresh);
  });
};
