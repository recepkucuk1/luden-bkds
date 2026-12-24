/**
 * Kişinin o gün kurumda kaldığı süre (dk): ilk okuma → son okuma.
 *
 * Tek okuması olan kişi bugün içeride sayılır ve süresi canlı işler (`liveNow`).
 * Geçmiş günde "şu an" anlamsızdır: `liveNow` null verilir, süre 0 kalır.
 */
export function stayMinutes(
  p: { firstEntry: string | null; lastExit: string | null; lastActivity: { activity_time: string } },
  liveNow: number | null,
): number {
  if (!p.firstEntry) return 0;
  const endMs = !p.lastExit && liveNow !== null ? liveNow : Date.parse(p.lastActivity.activity_time);
  return Math.max(0, Math.floor((endMs - Date.parse(p.firstEntry)) / 60000));
}
