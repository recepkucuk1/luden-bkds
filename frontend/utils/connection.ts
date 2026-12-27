/**
 * Bağlantı durumu mantığı — ekranda "Canlı" yazıp yazamayacağımıza karar verir.
 *
 * İki ayrı halka var: telefon ↔ bilgisayar (WebSocket) ve bilgisayar ↔ BRY
 * sunucusu. "Canlı" ancak ikisi de sağlamsa doğrudur.
 */

/** Backend 15 sn'de bir durum mesajı yollar (routes/index.ts WS_HEARTBEAT_MS); üç kez kaçarsa kopmuştur. */
export const WS_SILENCE_LIMIT_MS = 45_000;

export interface BryStatus {
  online: boolean;
  /** Bilgisayarın BRY sunucusundan en son ne zaman veri alabildiği (ISO). */
  lastSuccessAt: string | null;
  /** Sunucu değil Mac engelliyor: Yerel Ağ izni uygulamaya işlemiyor. */
  macBlocked?: boolean;
}

export interface ConnectionState {
  label: string;
  tone: 'green' | 'amber' | 'red';
}

export function connectionState(s: {
  error: string | null;
  wsConnected: boolean;
  bryOnline: boolean;
}): ConnectionState {
  // Nedeni bilinen kesinti, genel hatadan önce gelir. Bilgisayara bağlı değilken
  // BRY bilgisi eskidir, ona güvenilmez.
  if (s.wsConnected && !s.bryOnline) return { label: 'Kesinti', tone: 'red' };
  if (s.error) return { label: 'Bağlantı kesik', tone: 'red' };
  if (!s.wsConnected) return { label: 'Bekleniyor', tone: 'amber' };
  return { label: 'Canlı', tone: 'green' };
}

/** Bilgisayar uyursa ya da ağdan düşerse kapanma mesajı gelmez; sessizlikten anlaşılır. */
export function isSilent(lastMessageAt: number, now: number): boolean {
  return now - lastMessageAt > WS_SILENCE_LIMIT_MS;
}

export interface OutageNotice {
  title: string;
  detail: string;
  /** Mac'te izni düzeltme adımları da gösterilsin mi (MacNetworkSteps). */
  macSteps: boolean;
}

/** Kesintide kullanıcıya gösterilen açıklama. `onComputer`: uygulamanın kurulu olduğu bilgisayar. */
export function outageNotice(status: BryStatus, now: Date, onComputer: boolean): OutageNotice {
  const since = lastDataText(status.lastSuccessAt, now);
  if (status.macBlocked) {
    return {
      title: "Mac, BRY Takip'in kurum ağına çıkmasını engelliyor",
      detail:
        since +
        (onComputer
          ? 'Uygulama güncellendikten sonra olabilir. Düzeltmek için:'
          : "Kurumdaki bilgisayarda BRY Takip'i açın; ne yapılacağı orada yazıyor."),
      macSteps: onComputer,
    };
  }
  return {
    title: 'BRY sunucusundan veri gelmiyor',
    detail: `${since}BRY sunucusu açık mı, ağa bağlı mı? Düzelince liste kendiliğinden yenilenir.`,
    macSteps: false,
  };
}

function lastDataText(lastSuccessAt: string | null, now: Date): string {
  if (!lastSuccessAt) return '';
  const timeZone = 'Europe/Istanbul';
  const at = new Date(lastSuccessAt);
  const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone });
  const time = at.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone });
  const date =
    day(at) === day(now)
      ? ''
      : `${at.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', timeZone })} `;
  return `Son veri: ${date}${time}. `;
}
