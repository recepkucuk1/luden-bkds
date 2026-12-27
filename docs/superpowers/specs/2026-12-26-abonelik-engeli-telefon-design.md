# Abonelik bitince telefonların da kapanması: tasarım

Tarih: 26 Aralık 2026. Durum: onaylandı, uygulandı, v0.9.1 ile yayınlandı.

## Sorun (denenerek doğrulandı)

Uydurma kişilerle, ayrı bir portta denendi. Bilgisayarda lisans "abonelik geçersiz"
durumundayken:

| Yer | Sonuç |
|---|---|
| Bilgisayar, Bugün | Engel ekranı çıkıyor |
| Bilgisayar, Takvim ve Bireyler | Engel yok, veri görünüyor |
| Eşli telefon | Engel yok, liste "Canlı" |
| Telefonun kullandığı 9 veri ucu ve canlı bildirimler | Hepsi veri veriyor |

Sebep: lisans durumu yalnız bilgisayardaki pencerenin tarayıcı belleğinde
(`localStorage`). Veriyi dağıtan arka uç lisans diye bir şey bilmiyor.

## Neden "geçersizse hemen kapat" demiyoruz?

`brytakip.com` dönem bittiği anda "geçersiz" demeye başlıyor. Oysa iyzico yenileme
parasını bundan sonra, Temmuz'daki vakada yaklaşık 1 gün sonra çekti. Arada ödeyen
kurum da "geçersiz" görünür. Bilgisayar ekranı bu yanlış engeli bugün de verebiliyor;
telefonlara aynen taşırsak ödeyen kurumun tamamı kapanır.

## Kural

**Telefonlar, site 3 gün boyunca "geçersiz" demeye devam ederse kapanır.**

| Durum | Telefonlar |
|---|---|
| Lisans hiç girilmemiş | Bugünkü gibi açık |
| Deneme sürüyor, abonelik aktif, iptal edilmiş ama dönem sürüyor | Açık |
| Site "geçersiz" dedi (deneme ya da dönem bitti, ödeme alınamadı, anahtar geçersiz, başka cihaza bağlı) | 3 gün daha açık, sonra kapalı |
| Lisans yönetim panelinden iptal edildi (`REVOKED`) | Hemen kapalı |
| İnternet yok ya da site çalışmıyor | Ödenmiş son güne kadar açık (en az 24 saat), üstüne 3 gün |
| Ödeme yapıldı | Bilgisayar en geç 5 dakikada bir sorar; telefonlar kendiliğinden açılır |

Emniyet: telefonlar yalnız zaman geçti diye kapanmaz. Süre dolduktan **sonra** yapılmış ve
"geçerli" cevabı getirmemiş bir kontrol gerekir. Bilgisayardaki pencere çalışmıyor ve
kontrol yapamıyorsa telefonlar olduğu gibi kalır.

Bilgisayar ekranının kuralı değişmez: geçersizse hemen, internet yoksa 24 saat sonra
engellenir. Kurum yetkilisi böylece önce bilgisayarda uyarılır, telefonlar 3 gün sonra gelir.

## Kim ne görür?

**Telefon**, bütün sayfalarda tam ekran:

> **Telefonlar şu an kapalı**
> Kurumun BRY Takip aboneliği aktif değil. Kurum yetkilisi bilgisayardaki BRY Takip'ten
> yenileyebilir. Yenilenince bu ekran kendiliğinden kalkar.

İnternet yüzünden kapandıysa ikinci cümle: "Abonelik 3 günden uzun süredir
doğrulanamadı. Bilgisayarın internet bağlantısını kontrol edin."

Telefonun eşleşmesi silinmez, yeniden kod istenmez. 3 günlük sürede telefonda uyarı çıkmaz.

**Bilgisayar**, bugünkü engel ekranına bir satır eklenir: "Bu durum sürerse eşli telefonlar
ve veli ekranı 29 Aralık Salı günü kapanacak." ya da "Eşli telefonlar ve veli ekranı da
kapalı." Saat yazılmaz: telefonlar o andan sonraki ilk kontrolde kapanır, dakika sözü verilemez.

Engel ekranı bilgisayarda Ayarlar dışındaki bütün sayfalara gelir. Ayarlar açık kalır,
çünkü lisans oradan yenileniyor.

## Seçenekler

1. **Seçilen: siteye bilgisayardaki pencere sorar, arka uç sonucu saklar ve telefonları kapatır.**
   Sahada çalışan sorgu yolu aynı kalır.
2. Arka uç siteye kendisi sorar. Pencereye bağlı olmaz. Ama arka uç Windows'un sertifika
   ve vekil sunucu ayarlarını kendiliğinden kullanmaz; HTTPS'i tarayan bir antivirüs varsa
   pencere siteye ulaşırken arka uç ulaşamayabilir ve ödeyen kurum kapanabilir.
3. Telefonda yalnız engel ekranı gösterilir. Veri akmaya devam eder, istenen bu değil.

## Nasıl çalışır?

```
pencere → brytakip.com (bugünkü sorgu)
pencere → arka uç: "geçerli" | "geçersiz" | "ulaşılamadı"
arka uç → license.json, telefonlara izin kararı
```

Arka uçta tutulanlar: `refusedSince` (ilk "geçersiz"), `revoked`, `paidUntil`, `lastOkAt`,
`lastCheckAt`. Lisans anahtarı ve kurum bilgisi buraya yazılmaz.

- "geçerli": `refusedSince` silinir, `paidUntil` ve `lastOkAt` yenilenir.
- "geçersiz": `refusedSince` boşsa şimdi yazılır.
- "ulaşılamadı": yalnız `lastCheckAt` ilerler. Sitenin tanınmayan cevabı da (hata sayfası)
  buraya girer.
- Kapanma anı: `refusedSince` + 3 gün (`REVOKED` ise beklemeden). `refusedSince` yoksa
  `paidUntil` ile `lastOkAt` + 24 saatin geç olanı + 3 gün. İkisi de yoksa kapanma yok.
- Kapalı: `lastCheckAt` ≥ kapanma anı.
- Dosya yoksa ya da bozuksa: açık.

`paidUntil`, denemede deneme sonu, diğerlerinde dönem sonudur.

Telefon tarafı:

- Kapalıyken telefonun bütün veri istekleri `402` ve anlaşılır bir metin alır. `401`
  verilmez, yoksa telefon eşleşmesini siler.
- Canlı bağlantı açık kalır ama giriş-çıkış göndermez; 15 saniyede bir giden durum mesajı
  "kapalı" bilgisini taşır. Açılınca telefon listeyi kendisi yeniler.

Pencere tarafı:

- Kontrol yalnız Bugün sayfasında değil, hangi sayfa açıksa orada çalışır.
- Son cevap "geçerli" ise bugünkü gibi saatte bir, değilse 5 dakikada bir sorar.
- macOS gizli pencereyi tamamen uyutuyor: denemede ne zamanlayıcı ne de canlı bağlantı
  mesajı işlendi. `tauri.conf.json` içindeki `"backgroundThrottling": "disabled"` bunu
  kapatır (macOS 14 ve sonrası). Daha eski macOS'ta kontrol yalnız uygulama açılırken ve
  pencere gösterildiğinde yapılır; o arada telefonlar olduğu gibi kalır.

## Güncelleyen kurumlar

| Kurum | Ne olur |
|---|---|
| Aboneliği geçerli | Hiçbir şey değişmez |
| Lisansı hiç girmemiş | Hiçbir şey değişmez |
| Aboneliği bitmiş, telefondan kullanıyor | Süre güncellemeden sonraki ilk kontrolde başlar: 3 gün açık, bilgisayarda tarih yazar |
| Telefonda eski sayfa duruyor | Yeni ekran yerine aynı metni bugünkü hata şeridinde görür |

## Parçalar

| Dosya | Görev |
|---|---|
| `backend/src/services/licenseGate.ts` (yeni) | Kural ve `license.json`. |
| `backend/src/routes/index.ts` | İzin denetimine bir satır, `POST /api/license/report` (yalnız bilgisayar), canlı bağlantıda kapalı denetimi. |
| `backend/src/server.ts` | `licenseGate` kurulumu. |
| `frontend/utils/license.ts` (yeni) | Sitenin cevabını "geçerli / geçersiz / ulaşılamadı" diye ayıran saf fonksiyon. Bilgisayar engeli de bunu kullanır. |
| `frontend/composables/useLicense.ts` | Her kontrolden sonra arka uca bildirir. |
| `frontend/composables/useLicenseCheck.ts` (yeni) | Kontrolün zamanlaması: açılışta, 5 dakikada bir, pencereye dönünce. |
| `frontend/composables/useBkds.ts` | `402` ve durum mesajından "kapalı" bilgisini okur. |
| `frontend/components/LicenseBlock.vue` | Telefon metni ve bilgisayardaki tarih satırı. |
| `desktop/src-tauri/tauri.conf.json` | Gizli pencerede kontrolün sürmesi için tek satır. |
| `frontend/layouts/default.vue`, `frontend/pages/index.vue` | Engel ve kontrol sayfadan ortak iskelete taşınır. |

`auth.ts` ve `polling.ts` dosyalarına dokunulmaz.

## Testler

Önce test, sonra kod:

- Kural: tablodaki her satır, sınır anları, pencere hiç bildirmezse açık kalma, bilgisayar
  tatil boyunca kapalı kalıp açılınca, yeniden başlatma, bozuk dosya.
- Uçlar: kapalıyken 9 veri ucu ve fotoğraf `402`, bilgisayarın kendisi `200`, eşleşmemiş
  telefon yine `401`, telefon `license/report` çağıramaz, açılınca aynı eşleşmeyle `200`.
- Canlı bağlantı: kapalıyken giriş-çıkış gitmez, durum mesajı gider, açılınca akış döner.
- Cevap ayrımı: deneme, aktif, iptal edilmiş ama süren, bitmiş, ödeme bekleyen, `PENDING`,
  site hatası, internet yok.
- Elle: bu belgedeki denemenin aynısı, düzeltilmiş uygulamayla. Gizli pencere aynı motorla
  (WKWebView) ayrı bir denemede ölçüldü; kurulu uygulamada ve Windows'ta sürümden önce
  bakılacak.

## Veli ekranı

Telefonlarla aynı anda kapanır ve açılır (27 Aralık 2026'da eklendi). `/api/screen` telefon
izninden geçmediği için denetimi `routes/screen.ts` kendisi yapar; böylece bilgisayara HDMI ile
bağlı ekran da kapanır. Velilere abonelikten söz edilmez: ekranda "Şu an bilgi alınamıyor"
yazar, sebep cevapta da bulunmaz. Televizyonun izni silinmez.

## Kapsam dışı

- Lisans girilmemiş kurulumu sınırlamak.
- Sitenin yenileme sırasında "geçersiz" demesi. Asıl düzeltmesi `brytakip-api` tarafında.
- Ayarlar'da yanlış anahtar yazınca doğru anahtarın üstüne yazılması (bugün de var).
