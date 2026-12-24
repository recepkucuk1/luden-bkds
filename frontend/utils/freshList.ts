import { ref, watch, type Ref } from 'vue';

/**
 * Açılıp kapanan bir bölümün listesi (ör. kartın altındaki hareketler).
 *
 * `version` listenin hangi hâline baktığımızı söyler. Bölüm açıkken değişirse
 * liste kendiliğinden yenilenir; kapalıyken değişirse bir sonraki açılışta.
 * Değişmediyse kapatıp açmak yeniden istek atmaz.
 */
export function useFreshList<T>(opts: {
  isOpen: () => boolean;
  version: () => string;
  fetchItems: () => Promise<T[]>;
}) {
  const items = ref([]) as Ref<T[]>;
  const loading = ref(false); // yalnız gösterecek liste yokken; yenilemede eski liste ekranda kalır
  const failed = ref(false);
  let loadedVersion: string | null = null;
  let latestRequest = 0;

  const load = async () => {
    const version = opts.version();
    const request = ++latestRequest;
    loading.value = items.value.length === 0;
    failed.value = false;
    try {
      const data = await opts.fetchItems();
      if (request !== latestRequest) return; // arada daha yeni bir istek atıldı
      items.value = data;
      loadedVersion = version;
    } catch {
      if (request === latestRequest) failed.value = true;
    } finally {
      if (request === latestRequest) loading.value = false;
    }
  };

  watch([opts.isOpen, opts.version], ([open, version]) => {
    if (open && version !== loadedVersion) load();
  });

  return { items, loading, failed, load };
}
