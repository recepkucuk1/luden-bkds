/** Kişi ayrıntısının sağ panele sığdığı genişlik (tailwind `wide` ile aynı). */
const WIDE = '(min-width: 1200px)';

export const useWide = () => {
  const wide = ref(false);
  let query: MediaQueryList | null = null;
  const sync = () => {
    wide.value = query?.matches ?? false;
  };
  onMounted(() => {
    query = window.matchMedia(WIDE);
    sync();
    query.addEventListener?.('change', sync);
  });
  onUnmounted(() => query?.removeEventListener?.('change', sync));
  return wide;
};
