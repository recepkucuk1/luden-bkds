/**
 * useBkds — backend ile konuşan ana composable
 *
 * Sorumlulukları:
 *  - Snapshot'ı fetch etmek
 *  - WebSocket'a bağlanıp yeni olay geldiğinde snapshot'ı yenilemek
 *  - Reactive state sağlamak (her sayfada `useBkds()` çağrılınca aynı veri)
 *
 * Nuxt'ın useState'i sayesinde state SSR-safe ve global.
 */

import { isSilent, type BryStatus } from '~/utils/connection';

interface Individual {
  uuid: string;
  full_name: string;
  identity_number: string;
  individual_type: number;
  gender: 'Erkek' | 'Kadın';
  birth_date: string | null;
}

interface Activity {
  uuid: string;
  individual_uuid: string;
  activity_type: 'entry' | 'exit';
  activity_time: string;
  created_at: string;
  updated_at: string;
  is_matched_manually: boolean;
  manuel_match_time: string | null;
  manual_match_similarity_score: number | null;
  roi_url: string;
}

interface PresenceItem {
  individual: Individual;
  lastActivity: Activity;
  todayActivityCount: number;
  firstEntry: string | null;
  lastExit: string | null;
  isContinued: boolean;   // sayım elle sürdürülüyor ("Saymaya devam et"); lastExit bu yüzden null
  hasManualMatch: boolean;
}

interface RecentActivityItem {
  activity: Activity;
  individual: Pick<Individual, 'uuid' | 'full_name'>;
}

export interface Snapshot {
  generatedAt: string;
  date: string;           // hangi günün snapshot'ı (YYYY-MM-DD, TR günü)
  isToday: boolean;       // bugün mü? (UI canlı/geçmiş ayrımı için)
  todayCount: number;
  presence: PresenceItem[];
  recentActivities: RecentActivityItem[];
  manualMatchToday: number;
  hourlyDistribution: number[]; // 24 eleman, her TR saatinin (0-23) aktivite sayısı
}

// ─── Backend port keşfi (sadece Tauri/localhost senaryosu) ──────────────
// Backend normalde 8787'de; o port doluysa 8788+'a düşebilir (server.ts
// port fallback). Bundled Tauri webview'i hangi portta olduğunu bilmediği
// için startup'ta /healthz ile 8787..8796 aralığını tarar. İlk yanıt veren
// porta kilitlenir. Telefon senaryosunda gerek yok (loc.host doğru portu verir).
const BACKEND_PORT_MIN = 8787;
const BACKEND_PORT_MAX = 8796;
let _backendPort = BACKEND_PORT_MIN;

export function getBackendPort(): number {
  return _backendPort;
}

let _discoveryDone = false;

async function probeRange(): Promise<boolean> {
  for (let p = BACKEND_PORT_MIN; p <= BACKEND_PORT_MAX; p++) {
    try {
      const r = await fetch(`http://localhost:${p}/healthz`, {
        signal: AbortSignal.timeout(800),
      });
      if (r.ok) {
        _backendPort = p;
        return true;
      }
    } catch {
      /* bu port yanıt vermedi, sıradakine geç */
    }
  }
  return false;
}

export async function ensureBackendPort(): Promise<void> {
  if (_discoveryDone || typeof window === 'undefined') return;
  const loc = window.location;
  const isLocal =
    loc.protocol === 'tauri:' ||
    loc.hostname === 'tauri.localhost' ||
    loc.hostname === 'localhost' ||
    loc.hostname === '127.0.0.1';
  if (!isLocal) {
    _discoveryDone = true; // telefon: probe gereksiz
    return;
  }
  // Mutlu yol: 8787 ayakta → ilk round anında bulur, gecikme yok.
  // Backend henüz açılmadıysa (spawn gecikmesi) kısa aralıklarla ~3sn dene.
  const ROUNDS = 6;
  for (let round = 0; round < ROUNDS; round++) {
    if (await probeRange()) {
      _discoveryDone = true;
      return;
    }
    await new Promise((res) => setTimeout(res, 500));
  }
  // Bulunamadı → default 8787 kalır; _discoveryDone false, sonra tekrar denenebilir.
}

// WebSocket uygulama genelinde TEKTİR: kaç bileşen useBkds() çağırırsa çağırsın
// aynı bağlantıyı paylaşır, sayfa değişince de açık kalır (bildirimler sürsün).
let ws: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let healthCheckTimer: ReturnType<typeof setInterval> | null = null;
let lastMessageAt = 0;

export const useBkds = () => {
  const config = useRuntimeConfig();
  const auth = useAuth();

  // Backend URL hesaplama — sayfa açıldığı host'u baz alır
  // - Tauri içinde (bundled webview): localhost:<keşfedilen port>
  //     Backend 8787 doluysa 8788+'a düşebilir; startup probe ile bulunur.
  // - Telefondan açıldı: frontend zaten backend'den yüklendiği için loc.host
  //     gerçek portu içerir (ör. Mac-IP:8788) — otomatik doğru.
  const computeBackendUrl = (): string => {
    if (typeof window !== 'undefined') {
      const loc = window.location;
      if (
        loc.protocol === 'tauri:' ||
        loc.hostname === 'tauri.localhost' ||
        loc.hostname === 'localhost' ||
        loc.hostname === '127.0.0.1'
      ) {
        return `http://localhost:${getBackendPort()}`;
      }
      // Telefon: frontend backend'den geldi → loc.host = doğru host:port
      return `${loc.protocol}//${loc.host}`;
    }
    return config.public.backendUrl || 'http://localhost:8787';
  };
  // String, ref değil — kullanan yerlerde .value gerekmez
  const backendUrl = computeBackendUrl();

  // Token'ı storage'tan ilk seferde yükle
  if (typeof window !== 'undefined') {
    auth.loadFromStorage();
  }

  const snapshot = useState<Snapshot | null>('bkds-snapshot', () => null);
  const loading = useState<boolean>('bkds-loading', () => false);
  const error = useState<string | null>('bkds-error', () => null);
  const wsConnected = useState<boolean>('bkds-ws-connected', () => false);
  // Bilgisayar BRY sunucusundan veri alabiliyor mu (backend WS ile bildirir)
  const bryStatus = useState<BryStatus>('bkds-bry-status', () => ({
    online: true,
    lastSuccessAt: null,
  }));
  // Abonelik engeli: telefona gösterilecek metin (yalnız telefonda dolar), yoksa null
  const licenseMessage = useState<string | null>('bkds-license-message', () => null);
  // Bilgisayara bağlıyız ama o BRY sunucusuna ulaşamıyor
  const bryOutage = computed(() => wsConnected.value && !bryStatus.value.online);
  const lastNotification = useState<{ name: string; type: string; time: string } | null>(
    'bkds-last-notif',
    () => null,
  );
  // Seçili gün — null = bugün (canlı + WS). YYYY-MM-DD = geçmiş gün (statik).
  const selectedDate = useState<string | null>('bkds-selected-date', () => null);

  const fetchSnapshot = async () => {
    loading.value = true;
    error.value = null;
    try {
      const url = selectedDate.value
        ? `${backendUrl}/api/snapshot?date=${selectedDate.value}`
        : `${backendUrl}/api/snapshot`;
      const data = await $fetch<Snapshot>(url, {
        headers: auth.authHeader(),
      });
      snapshot.value = data;
      licenseMessage.value = null;
    } catch (err: any) {
      // 401 → token geçersiz, eşleştirme sayfasına gönder
      if (err?.response?.status === 401 && !auth.isLocalhost()) {
        auth.clearToken();
        if (typeof window !== 'undefined' && window.location.pathname !== '/pair') {
          window.location.href = '/pair';
          return;
        }
      }

      // Hata mesajını duruma göre insancıllaştır
      const status = err?.response?.status;
      const backendError = err?.data?.error;
      if (status === 402) {
        licenseMessage.value = backendError;
      } else if (status === 502) {
        // Backend BRY'ye ulaşamadı
        error.value = backendError ?? 'BRY sunucusuna ulaşılamıyor. Sunucu açık mı, aynı ağda mısınız?';
      } else if (status === 503) {
        // Henüz yapılandırılmamış (middleware zaten /setup'a göndermeli)
        error.value = 'BRY yapılandırılmamış. Kurulum sayfasına yönlendiriliyorsunuz...';
      } else if (status === 504 || err?.message?.includes('timeout')) {
        error.value = 'Bağlantı zaman aşımına uğradı. BRY sunucusu yavaş veya ulaşılamaz.';
      } else if (err?.message?.includes('fetch failed') || err?.message?.includes('Failed to fetch') || !status) {
        // Network seviyesi — backend'e (Mac uygulamasına) ulaşılamadı
        if (auth.isLocalhost()) {
          error.value = 'Backend ile bağlantı kesildi. Uygulama beklenmedik şekilde kapanmış olabilir.';
        } else {
          error.value = 'Bilgisayardaki BRY Takip uygulamasına ulaşılamıyor. Bilgisayar açık mı, aynı WiFi\'de misiniz?';
        }
      } else {
        error.value = backendError ?? err?.message ?? 'Beklenmedik bir hata oluştu';
      }
    } finally {
      loading.value = false;
    }
  };

  // Yerel bildirim — telefon kurum WiFi'sinde ve uygulama açıkken/yakındayken çalışır.
  // Push subscription, VAPID, Apple/Google sunucuları YOK. Veri kurum dışına çıkmıyor.
  // Sadece ekran görünmüyorken tetikle — sayfa açıkken in-app banner zaten gösteriyor.
  //
  // Tauri içinde: tauri-plugin-notification → macOS Notification Center'a düzgün entegre,
  // izin yönetimi Sistem Ayarları → Bildirimler → BRY Takip üzerinden yapılır.
  // Tarayıcı/PWA: standart Notification API.
  const isInTauri = (): boolean => {
    if (typeof window === 'undefined') return false;
    return '__TAURI_INTERNALS__' in window || '__TAURI__' in window;
  };

  const showLocalNotification = async (name: string, action: string, time: string) => {
    if (typeof window === 'undefined') return;
    if (document.visibilityState === 'visible') return;

    const formatted = new Date(time).toLocaleTimeString('tr-TR', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Istanbul',
    });
    const body = `${formatted} · ${action}`;

    // Tauri context: native plugin
    if (isInTauri()) {
      try {
        const { isPermissionGranted, sendNotification } = await import(
          '@tauri-apps/plugin-notification'
        );
        if (!(await isPermissionGranted())) return;
        await sendNotification({ title: name, body });
      } catch {/* sessizce */}
      return;
    }

    // Browser/PWA context: standart Notification API
    if (!('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    const opts: NotificationOptions = {
      body,
      icon: '/icon.svg',
      badge: '/icon.svg',
      tag: 'activity',
    };
    if (navigator.serviceWorker?.ready) {
      navigator.serviceWorker.ready
        .then((reg) => reg.showNotification(name, opts))
        .catch(() => {
          try { new Notification(name, opts); } catch {/* iOS Safari tab dışı bloklayabilir */}
        });
    } else {
      try { new Notification(name, opts); } catch {/* ignore */}
    }
  };

  // WebSocket sağlık kontrolü — kapalı ya da "yarı ölü" ise yeniden bağlan.
  // Yarı ölü: bilgisayar uyudu / WiFi koptu / iOS arkaplandan döndü; tarayıcı
  // bağlantıyı hâlâ açık sanır ama mesaj gelmez.
  const ensureConnected = () => {
    if (document.visibilityState !== 'visible') return;
    const closed =
      !ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING;
    if (closed || isSilent(lastMessageAt, Date.now())) connectWs();
  };

  const connectWs = () => {
    if (typeof window === 'undefined') return;
    // Eski bağlantı varsa bırak ve yenisini kur. Önce `ws` boşaltılır: eskisinin
    // geç gelen olayları (özellikle onclose) yeni bağlantıyı etkilememeli, yoksa
    // her kapanış yeni bir bağlanma tetikler ve 2 sn'lik sonsuz döngü olur.
    const old = ws;
    ws = null;
    wsConnected.value = false;
    try { old?.close(); } catch {}
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }

    const wsUrl = backendUrl.replace(/^http/, 'ws') + '/ws' + auth.wsTokenParam();
    const socket = new WebSocket(wsUrl);
    ws = socket;
    lastMessageAt = Date.now();
    healthCheckTimer ??= setInterval(ensureConnected, 5000);

    socket.onopen = () => {
      if (socket !== ws) return;
      wsConnected.value = true;
      // Bağlanır bağlanmaz snapshot'ı yenile (uzun süre bağlantısızken state eski olabilir)
      fetchSnapshot();
    };

    socket.onmessage = (ev) => {
      if (socket !== ws) return;
      lastMessageAt = Date.now();
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'newActivity') {
          const { activity, individual } = msg.payload;
          const name = individual?.full_name ?? 'Bilinmeyen';
          const action = activity.activity_type === 'entry' ? 'giriş' : 'çıkış';
          lastNotification.value = {
            name,
            type: action,
            time: activity.activity_time,
          };
          showLocalNotification(name, action, activity.activity_time);
          fetchSnapshot();
          setTimeout(() => {
            lastNotification.value = null;
          }, 4000);
        } else if (msg.type === 'snapshotReady') {
          fetchSnapshot();
        } else if (msg.type === 'status') {
          const status: BryStatus = msg.payload;
          const recovered = status.online && !bryStatus.value.online;
          bryStatus.value = status;
          const reopened = licenseMessage.value !== null && !msg.licenseMessage;
          licenseMessage.value = msg.licenseMessage ?? null;
          // Kesinti ya da abonelik engeli bitti, ya da son liste isteği hata verdi →
          // kullanıcı bir şeye basmadan listeyi tazele, uyarı kendiliğinden kalksın
          if (recovered || reopened || (status.online && error.value)) fetchSnapshot();
        }
      } catch {
        /* ignore parse errors */
      }
    };

    socket.onclose = () => {
      if (socket !== ws) return;
      wsConnected.value = false;
      // Sayfa görünürse 2 sn sonra reconnect dene
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        reconnectTimer = setTimeout(connectWs, 2000);
      }
    };

    socket.onerror = () => {
      socket.close();
    };
  };

  /**
   * Foto proxy URL'ine token query param'ı ekle (img src gibi header taşıyamayan
   * context'ler için). Localhost'ta token gereksiz.
   */
  const photoUrl = (roiUrl: string): string => {
    const m = roiUrl.match(/\/media\/(.+)$/);
    if (!m) return roiUrl;
    const base = `${backendUrl}/api/photos/${m[1]}`;
    if (auth.isLocalhost()) return base;
    if (!auth.token.value) return base;
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}token=${encodeURIComponent(auth.token.value)}`;
  };

  /**
   * Korumalı endpoint'e fetch için ortak header bundle.
   */
  const authHeaders = (): Record<string, string> => auth.authHeader();

  /**
   * Seçili günü değiştir. null = bugün (canlı), YYYY-MM-DD = geçmiş gün.
   * WS geçmişe bakarken de açık kalır: giriş/çıkış bildirimleri kesilmesin.
   */
  const setDate = async (date: string | null) => {
    selectedDate.value = date;
    await fetchSnapshot();
  };

  return {
    snapshot,
    loading,
    error,
    wsConnected,
    bryStatus,
    bryOutage,
    licenseMessage,
    lastNotification,
    selectedDate,
    setDate,
    fetchSnapshot,
    connectWs,
    backendUrl,
    photoUrl,
    authHeaders,
  };
};
