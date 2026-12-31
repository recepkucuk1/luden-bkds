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

/**
 * Bugünkü okumalara göre kişi içeride mi? Sunucunun ana ekran kuralıyla aynı:
 * ilk okuma giriş, sonraki okuma çıkış; kameranın yazdığı yöne bakılmaz.
 */
export function isInside(readings: Array<{ activity_time: string }>): boolean {
  return readings.length > 0 && readings.every((r) => r.activity_time === readings[0].activity_time);
}

/**
 * "Saymaya devam et" bölümü kimde görünür: bugün çıkmış görünen öğrencide ve
 * sayımı elle sürdürülende (durdurulabilsin diye).
 */
export function offersKeepCounting(
  p: { individual: { individual_type: number }; lastExit: string | null; isContinued: boolean },
  isToday: boolean,
): boolean {
  return isToday && p.individual.individual_type === 1 && (p.lastExit !== null || p.isContinued);
}
