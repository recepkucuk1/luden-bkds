# Veli ekranı: uygulama planı

> Tasarım: `docs/superpowers/specs/2026-12-26-veli-ekrani-design.md`. Aynı oturumda, sırayla
> ve önce test yazılarak uygulanır (superpowers:test-driven-development).

**Amaç:** Kurum girişindeki televizyon, öğrencilerin son giriş ve çıkışlarını maskeli adla göstersin.

**Yapı:** Backend hazır listeyi bellekte tutar ve ayrı bir ekran izniyle tek uçtan verir.
Televizyon tek dosyalık sade bir sayfayla 2 saniyede bir bu ucu okur. Açma ve kapama masaüstü
uygulamasındadır.

**Araçlar:** Fastify + TypeScript, `node:test` (`npm test`); Nuxt 3 + Tailwind; sahte BKDS
(`backend/src/test-support/fake-bkds.ts`).

Komutlar `backend/` içinde: tek dosya `npx tsx --test <dosya>`, hepsi `npm test`, tip denetimi
`npx tsc --noEmit`.

---

### 1. İzin denetimi eşleşen rotaya baksın

- [x] Test (`routes/index.test.ts`): eşleştirilmemiş cihaz, adresi nasıl yazarsa yazsın veri uçlarında
  401, yalnız bilgisayara açık uçlarda 403 alır.
- [x] `routes/index.ts`: denetim `req.url` yerine `req.routeOptions.url` kullanır.

### 2. `services/pairCode.ts`

```ts
export class PairCode {
  current(): string;           // yoksa ya da süresi dolduysa yenisini üretir
  expiresAt(): number;
  rotate(): string;
  verify(input: string): boolean; // 5 yanlışta kod değişir, doğruda değişmez
}
```

- [x] Test: doğru kod iki kez geçer; 5 yanlıştan sonra kod ölür, bilgisayarda yeniden gösterilince
  yenisi üretilir; 10 dakika sonra geçmez.
- [x] `auth.ts` bunu kullanır; dışarıya açık yöntemleri değişmez.

### 3. `services/screenAccess.ts`

```ts
export class ScreenAccess {
  constructor(storagePath: string); // <veri klasörü>/screen.json
  load(): Promise<void>;            // dosya yok ya da bozuksa KAPALI
  isEnabled(): boolean;
  enable(): Promise<void>;
  disable(): Promise<void>;         // bütün izinleri siler
  readonly code: PairCode;
  pair(code: string): Promise<string | null>; // kapalıyken null
  isValidToken(token?: string): boolean;      // kapalıyken false
  seen(client: string, now?: number): void;
  activeCount(now?: number): number;          // son 30 sn'de liste isteyen ekran
}
```

- [x] Test: kapalı gelir; açılınca eşlenir; yeniden yüklenince izin durur; kapatınca izin ölür ve
  yeniden açılınca geri gelmez; bozuk dosyada kapalı; 30 sn sonra etkin sayılmaz.

### 4. `services/screenFeed.ts`

```ts
export interface Reading { id: string; name: string; type: 'entry' | 'exit' | null; at: number }
export interface ScreenRow { id: string; name: string; type: 'entry' | 'exit' | null; time: string; minutesAgo: number }
export function dayReadings(snapshot: Pick<SnapshotPayload, 'presence' | 'recentActivities'>): Reading[];
export function screenRows(readings: Reading[], now: number): ScreenRow[]; // 30 dk, 9 satır, yeni üstte
export class ScreenFeed {
  constructor(presence: Pick<PresenceService, 'getSnapshot'>, polling: PollingService, isActive: () => boolean);
  read(now?: number): Promise<{ ok: boolean; rows: ScreenRow[] }>;
}
```

- [x] Kural testleri: personel; 30 dk; 9 satır; 5 dk tekrar; ilk okuma "çıkış" → Giriş; art arda
  "giriş" → yönsüz; giriş-çıkış-giriş; yönsüzden sonra kameranın yönü.
- [x] Tazeleme testleri: yeni okuma ekrana düşer; ekran açık değilken BKDS'ye gidilmez; kesintide
  `ok: false` ve boş liste.
- [x] `ok`: BKDS çevrimiçi, son başarılı okuma `max(60 sn, 3 × yoklama aralığı)`'ndan yeni, liste
  2 dakikadan yeni.

### 5. Pazar yoklaması (`services/polling.ts`)

```ts
export function pollDelay(now: Date, screenActive: boolean, normalMs: number, offHoursMs: number): number;
```

- [x] Test: hafta içi gündüz normal; pazar gündüz ekran kapalıyken yavaş, açıkken normal; gece her
  durumda yavaş.
- [x] `PollingService.setScreenActive(fn)`.
- [x] `hurry()`: ekran açıldığında sıradaki yoklama gereğinden uzaktaysa beklemeden yapılır
  (paket denemesinde ortaya çıktı: pazar günü ilk bir dakika kör geçiyordu).
- [x] `retryDelay(errors, screenActive, normalMs)`: BKDS kesintisinde ekran açıkken en çok 30 sn beklenir
  (tarayıcı denemesinde ortaya çıktı: bekleme 5 dakikaya uzuyordu).

### 6. `routes/screen.ts` ve izinler

| Uç | Cevap |
|---|---|
| `GET /api/screen` | `{ version, clock, ok, rows }`; kapalı 403 `{ disabled: true }`; izinsiz 401 `{ needsPair: true }` |
| `POST /api/screen/pair` `{ code }` | `{ token }`; yanlış 401; kapalı 403 |
| `GET /api/screen/settings` | `{ enabled, code, expiresAt, activeScreens }`; kapalıyken kod yok |
| `POST /api/screen/enable`, `/disable` | `GET settings` ile aynı |

- [x] Test: ekran izni `/api/snapshot`, `/api/individuals/:uuid`, `/api/photos/x.jpg`,
  `/api/daily-report`, `/api/screen/settings`, `/ws` için reddedilir; telefon izni ve kodu ekranda,
  ekran kodu telefonda geçmez; bilgisayarın kendisi kodsuz okur; kapalıyken o da okuyamaz; cevapta
  TC, doğum tarihi, engel kodu, kişi numarası, fotoğraf adresi yok.
- [x] `server.ts`: `ScreenAccess`, `ScreenFeed`, `/ekran` → `ekran.html` (`no-store`), sayfa sürümü
  dosyanın özeti.

### 7. `frontend/public/ekran.html`

- [x] Tek dosya, ES5, `XMLHttpRequest`. Görünümler: kod, kapalı, bilgi yok, liste. Adlar yalnız
  `textContent` ile yazılır.
- [x] `nuxt.config.ts`: `ekran.html` önbelleğe alınmaz, `/ekran` çevrimdışı sayfaya düşmez.

### 8. Masaüstü sayfası ve belge

- [x] `pages/veli-ekrani.vue`, Ayarlar satırı, menüde Ayarlar seçili kalır, `FirewallHelp` cihaz adı.
- [x] `LEGAL_AND_KVKK.md` §7'ye veli ekranı bölümü.

### 9. Doğrulama

- [x] `npm test`, `npx tsc --noEmit`, `npx vitest run`, `npm run generate`.
- [x] Sahte BKDS ile tarayıcıda: eşleme, tek ve toplu okuma, kesinti, kapatma, boş; 1920×1080,
  1280×720, dikey tablet; `/veli-ekrani` telefon ve masaüstü genişliğinde, açık ve koyu.
