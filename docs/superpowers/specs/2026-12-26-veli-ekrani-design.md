# Veli ekranı: tasarım

Tarih: 26 Aralık 2026. Durum: onaylandı.

## Amaç

Kurum girişindeki televizyonda veli, çocuğunun BKDS tarafından okunup okunmadığını
kimseye sormadan görsün. Bankadaki sıra ekranı gibi: uzaktan okunur, kimse dokunmaz.

Karar: giriş ve çıkış birlikte, ad maskeli, fotoğraf yok.

## Nasıl çalışır?

```
BKDS sunucusu → BRY Takip bilgisayarı → televizyon (kurum ağı, tarayıcı)
```

Televizyon `http://<bilgisayar-adresi>:8787/ekran` sayfasını açar. Sayfa 2 saniyede
bir listeyi ister. İnternete hiçbir şey çıkmaz.

| Kurulum | Nasıl |
|---|---|
| Televizyon bilgisayara yakın | HDMI ile ikinci ekran. Uygulamadaki "Bu bilgisayarda aç" sayfayı tarayıcıda açar. Kod istemez. |
| Televizyon uzakta | Android TV kutusu, eski laptop ya da tablet. Adres ve 6 haneli kod bir kez girilir. |

Akıllı TV'nin kendi tarayıcısı desteklenen kurulum değildir: çalışabilir, söz verilmez.

## Ekranda ne görünür?

- **Solda büyük kart:** son okunan öğrenci, "Okundu", ad, "Giriş, 14:02".
- **Sağda liste:** önceki en fazla 8 okuma.
- **Üstte:** saat. **Altta:** "Çocuğunuzun adı çıkmadıysa kameraya tekrar baksın ya da
  danışmaya haber verin."
- Koyu zemin, kobalt kart. Yazı boyu ekran genişliğine göre büyür.
- Köşede küçük "Tam ekran" düğmesi; tam ekrana geçince kaybolur.

| Durum | Ekran |
|---|---|
| Cihaz ilk kez açılıyor | 6 haneli kod girme alanı. Kumandayla yazılabilir; sonraki açılışlarda sorulmaz. |
| Son 10 dakikada okuma yok | Kart: "Kameraya bakın, adınız burada görünecek." |
| Birkaç kişi birden okundu | Hepsi listeye girer. Kartta sırayla 4'er saniye, bekleyen 3'ten fazlaysa 2'şer saniye. |
| Bilgisayara 10 saniyedir ulaşılamıyor, uygulama BKDS kesintisi bildiriyor ya da BKDS'den son başarılı okuma 1 dakikadan eski (dakikada bir yoklanan saatlerde 3 dakika) | Liste kalkar: "Şu an bilgi alınamıyor." Bağlantı gelince kendiliğinden döner. |
| Kurum ekranı kapattı | "Veli ekranı kapalı." |

## Listeye kim girer?

Kurallar tek bir saf fonksiyonda durur: girdi günün okumaları, çıktı ekran satırları.
Tekrar ve yön (3 ve 4) bütün güne bakılarak bulunur, süre ve satır sınırı (2) en son uygulanır.

1. Yalnız öğrenciler (`individual_type === 1`). Personel görünmez.
2. Yalnız son 30 dakikanın okumaları, en yeni üstte, en fazla 9 satır.
3. Kişinin gösterilen bir okumasından sonraki 5 dakika içindeki okumaları gösterilmez.
   Kapıda iki kez okunan çocuk "çıktı" gibi görünmesin.
4. Yön. Kamera giriş ile çıkışı sık karıştırdığı için yönü olduğu gibi yazmayız:
   - Günün ilk okuması her zaman **Giriş**.
   - Sonraki okumada kameranın yönü, kişinin bir önceki satırının tersiyse o yön yazılır.
   - Aynıysa yön yazılmaz, yalnız **Okundu** ve saat görünür.
   - Bir önceki satır yönsüz "Okundu" ise kameranın yönü yazılır.
5. Elle eşleştirilen kayıt da 30 dakikadan yeniyse görünür.

Telefon bildirimleri bugünkü gibi kameranın yönünü yazmaya devam eder; iki yer bazen
farklı söyleyebilir.

Uygulamadaki "birey filtresi" cihaza özeldir, veli ekranını etkilemez.

## Güvenlik

Televizyona telefon izni verilmez: o izin fotoğrafları, kişi ayrıntısını ve engel kodu
içeren raporları da açar.

- Ekranın kendi kodu ve kendi izni vardır. Bu izinle yalnız ekran listesi alınır;
  `/api` altındaki diğer uçlar ve `/ws` reddeder.
- Kod telefonunkinden farklıdır. Televizyona herkesin önünde girilen kodu gören biri
  onunla telefon eşleyemez.
- Kod 10 dakika geçerlidir, 5 yanlış denemede değişir (bugünkü kural).
- Cevapta yalnız şunlar vardır: kayıt numarası, maskeli ad, yön, saat metni, kaç dakika
  önce, şu anki saat, bağlantı durumu, sayfa sürümü. TC, doğum tarihi, engel kodu, kişi
  numarası ve fotoğraf adresi hiç gönderilmez.
- Kapatınca bütün ekran izinleri silinir.

## Açma ve kapama

Ekran **kapalı gelir**. Ayarlar'daki "Veli ekranı" satırı, yalnız bilgisayarda açılan
`/veli-ekrani` sayfasına götürür.

- **Kapalıyken:** ne görüneceğini anlatan kısa metin, "Velileri bilgilendirmek kurumun
  sorumluluğundadır" notu ve "Veli ekranını aç" düğmesi.
- **Açıkken:** adres, kod, bağlı ekran sayısı, "Bu bilgisayarda aç", "Kapat". Windows'ta
  güvenlik duvarı yardımı.
- Yardım metni: cihazda uyku kapatılmalı, sayfa açılış sayfası yapılmalı, bilgisayarın
  adresi modemden sabitlenmeli.

Başka ayar yok: süreler, satır sayısı ve görünüm sabittir.

## Hız

BKDS mesai saatlerinde 5 saniyede bir yoklanıyor; pazar günleri ve 22:00-07:00 arasında
dakikada bir. Son 30 saniyede bir ekran liste istediyse pazar 07:00-22:00 arasında da
5 saniye olur. Gece dakikada bir kalır: kurum kapalı, televizyon açık unutulmuş olabilir.

Aynı gün çıkıp yeniden giren kişinin ikinci girişi 30 saniyeyi bulabilir: BKDS özeti yalnız ilk
girişi ve son çıkışı verir, yeni girişi göstermez. Telefon bildirimlerinde de böyledir.

BKDS kesilince denemeler seyrekleşir (5 dakikaya kadar). Ekran açıkken en çok 30 saniye
beklenir; yoksa BKDS düzeldikten sonra ekran dakikalarca "bilgi alınamıyor" derdi.

Hesapla bizim payımız 10 saniyenin altında: en çok 5 saniye yoklama, 2 saniye ad sorgusu,
2 saniye sayfa. Ölçülmedi. BKDS'nin okumayı kendi
sunucusuna ne kadar geç yazdığını bilmiyoruz; kurumda ölçülecek.

## Parçalar

| Dosya | Görev |
|---|---|
| `backend/src/services/pairCode.ts` (yeni) | 6 haneli kod, süre, yanlış deneme. `auth.ts` içinden ayrılır, telefon ve ekran ayrı ayrı kullanır. |
| `backend/src/services/screenAccess.ts` (yeni) | Açık/kapalı, açılma zamanı ve ekran izinleri. Veri klasöründe `screen.json`. |
| `backend/src/services/screenFeed.ts` (yeni) | Yukarıdaki kurallar ve hazır liste. |
| `backend/src/services/polling.ts` | Pazar günü ekran açıkken hızlı yoklama. |
| `backend/src/routes/screen.ts` (yeni) | Aşağıdaki uçlar. |
| `backend/src/routes/index.ts` | İzin denetimi ekran uçlarını tanır; ekran izni başka hiçbir ucu açmaz. |
| `backend/src/server.ts` | `/ekran` adresi `ekran.html` dosyasını verir. |
| `frontend/public/ekran.html` (yeni) | Televizyon sayfası: tek dosya, kütüphanesiz, eski tarayıcılara uygun sade JavaScript. |
| `frontend/pages/veli-ekrani.vue` (yeni), `settings.vue` | Açma, kod, kapama. |
| `frontend/nuxt.config.ts` | `ekran.html` çevrimdışı önbelleğe alınmaz, yoksa güncellemeden sonra eski sayfa kalır. |
| `LEGAL_AND_KVKK.md` | Veli ekranı bölümü. |

| Uç | Kim |
|---|---|
| `GET /api/screen` | ekran izni ya da bilgisayarın kendisi |
| `POST /api/screen/pair` | herkes (doğru kodla) |
| `GET /api/screen/settings`, `POST /api/screen/enable`, `POST /api/screen/disable` | yalnız bilgisayar |

**Liste nasıl tazelenir?** `screenFeed` listeyi bellekte tutar. Yeni okuma olduğunda ya da
liste 30 saniyeden eskiyse, bir sonraki istekte bugünkü anlık görüntüden (`getSnapshot`)
yeniden kurar. Uygulama yeniden başlayınca son 30 dakika kendiliğinden gelir. BKDS'ye yükü
fazladan bir telefon kadardır; ekran açık değilse sıfırdır.

**Saat neden sunucudan?** Televizyonların saati sık yanlış olur. Sayfa saat hesabı yapmaz.

**Güncelleme:** cevaptaki sayfa sürümü değişince televizyon sayfayı kendisi yeniler.

**Eski bilgi neden ayrıca denetleniyor?** BKDS cevap vermeden asılı kalırsa istek ancak 30
saniyede düşer ve kesinti ikinci hatada bildirilir. O sırada ekran eski listeyi doğruymuş
gibi göstermesin.

## Testler

Sahte BKDS sunucusuyla, önce test sonra kod:

- Kurallar: personel, 30 dakika, 9 satır, 5 dakika tekrar, yön (ilk okuma "çıkış", art arda
  aynı yön, giriş-çıkış-giriş), elle eşleşme.
- Ekran izni `/api/snapshot`, kişi, fotoğraf, rapor ve `/ws` için reddedilir. Telefon kodu
  ekran izni, ekran kodu telefon izni vermez.
- Cevapta TC, doğum tarihi, engel kodu, kişi numarası ve fotoğraf adresi yok.
- Kapalıyken bilgisayarın kendisine de liste verilmez, kod kabul edilmez; kapatınca eski
  izin çalışmaz.
- Pazar günü ekran açıkken 5 saniye, kapalıyken 60; gece her durumda 60.
- Elle: 1920×1080, 1280×720, dikey tablet; kesinti, toplu giriş, boş gün, kapalı.
- Kurumda: gerçek televizyonda 3-4 metreden okunuyor mu, okumadan ekrana kaç saniye
  geçiyor, yön kaç kez "Okundu"ya düşüyor.

## KVKK

- Ekranda başka çocukların maskeli adı da görünür. `LEGAL_AND_KVKK.md` §7 veli paneli için
  "sadece kendi çocuğunun verisini görür" diyor; bu ekran o kuralın bilinçli istisnasıdır
  ve belgeye öyle yazılacak.
- Azaltmak için: maskeli ad, 30 dakika sınırı, kapalı gelmesi, fotoğraf ve ders bilgisinin
  olmaması.
- **Satıştan önce bir KVKK avukatına sorulacak:** maskeleme yeterli mi, veliden ayrıca rıza
  gerekir mi, girişe asılacak metin ne olmalı. Kurul'un 2017/62 sayılı ilke kararı hizmet
  alanlarında kişilerin birbirinin verisini görmesinin önlenmesini istiyor.

## Kapsam dışı

- "Yüz tanınmadı" uyarısı: Ağustos'ta günde yaklaşık 400 eşleşmemiş kayıt vardı, ekran boş
  yere uyarır.
- Tek bir öğrenciyi ekrandan çıkarma. Çocuğunun görünmesini istemeyen veli çıkarsa eklenir;
  avukat gerekli derse ilk sürüme girer.
- Sesli okuma, duyuru ve reklam alanı, kurum logosu.
- Abonelik bitince ekranı kapatma. Ayrı iş olarak yapıldı (27 Aralık 2026): ekran telefonlarla
  aynı anda kapanır, bkz. `2026-12-26-abonelik-engeli-telefon-design.md`.

## Sıra

1. `pairCode` ayrımı, `screenAccess`, uçlar ve izin testleri.
2. `screenFeed` kuralları, pazar yoklaması.
3. `ekran.html`.
4. `veli-ekrani` sayfası, Ayarlar satırı, KVKK belgesi.
5. Sahte veriyle görsel kontrol, sonra Luden Keşif'te gerçek televizyonla deneme.
6. Sürüm yayını ayrıca onaylanır.
