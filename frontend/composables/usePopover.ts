/** Dışına tıklanınca ya da Esc'e basılınca kapanan kutu. `root`: düğme ve kutuyu saran öğe. */
export const usePopover = () => {
  const open = ref(false);
  const root = ref<HTMLElement | null>(null);

  const onClick = (e: MouseEvent) => {
    if (open.value && !root.value?.contains(e.target as Node)) open.value = false;
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') open.value = false;
  };

  // capture: kutunun içinde tıklanınca kaybolan düğme (ör. "Temizle") dışarı sayılmasın
  onMounted(() => {
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey);
  });
  onUnmounted(() => {
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKey);
  });

  return { open, root };
};
