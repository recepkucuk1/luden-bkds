# Arayüz yenileme: tasarım notu ve uygulama sırası

Tarih: 24 Aralık 2026. Karar: bütün ekranlarda **A, Ders cetveli**; takvimin gün
sayfasında **B, Gün çizelgesi**.

## Amaç

Telefonda ve bilgisayarda aynı dili konuşan, bir bakışta "kim içeride, kaç ders
oldu, sonrakine ne kaldı" sorularını yanıtlayan bir arayüz. Hesaplar, veri akışı
ve durumlar değişmez.

## Ortak dil

- **Renk**: adlar göreve göre (`canvas`, `surface`, `ink`, `muted`, `line`,
  `brand`, `warn`, `danger`). Açık/koyu değerler tek yerde, `assets/css/main.css`
  içinde CSS değişkeni. Şablonda `dark:` yazılmaz.
- **Mavi** (kobalt, 2026-12-26'ya kadar yeşildi) marka, "içeride" ve sayılan ders
  demek. **Sarı** yalnız "5 dk ya da daha az kaldı"; açıkta lacivert zemin üstünde.
  **Gri** çıkmış kişi ve personel. **Turuncu** yalnız uyarı. **Kırmızı** hata,
  kesinti ve en ciddi uyarı (uzun süredir hiç görülmeyen kişi, %70 altı benzerlik). Ders sayısı renkle değil
  rakam ve cetvelle anlatılır.
- **Yazı**: Hanken Grotesk (SIL OFL), dosyası projede. En küçük yazı 13 px.
- **Dokunma alanı**: en az 44 px.
- **Köşe**: kontrol 14 px, kart 18 px. **Gölge**: yalnız üstte açılan panelde.
- **Hareket**: 150-200 ms; `prefers-reduced-motion` hepsini kapatır.
- Kullanılmayan CSS: `:has`, container query, `color-mix`, `backdrop-filter`.

## Yerleşim

| Genişlik | Gezinme | Liste |
|---|---|---|
| 900 px altı | altta sekme çubuğu | kart açılınca hareketler satırın altında |
| 900 px ve üstü | solda menü | tablo gibi satır |
| 1200 px ve üstü | solda menü | seçilen kişi sağdaki panelde |

- Sağ panel kendiliğinden kişi seçmez: fotoğraflar yalnız kullanıcı isteyince görünür.
- "Telefon ekle" yalnız bilgisayarda görünür (bugünkü kural).
- Kurulum ve eşleştirme ekranlarında menü yoktur.
- Masaüstü uygulaması 420 px genişlikte açılır; ilk görünen telefon düzenidir.

## Bileşenler

| Dosya | Görev |
|---|---|
| `layouts/default.vue` | sol menü / alt çubuk |
| `PageHeader.vue` | sayfa başlığı, geri, sağ alan |
| `StatusStrip.vue` | bütün uyarı ve bilgi şeritleri |
| `SegmentedTabs.vue`, `SearchField.vue` | sekme ve arama |
| `EmptyState.vue`, `SkeletonRows.vue` | boş ve yükleniyor |
| `MaskedName.vue` | maskeli isim; yıldız sayısı korunur (iki kişi karışmasın) |
| `LessonRuler.vue` | 40/90/140 dk cetveli |
| `DaySummary.vue` | içeride, geldi, ders, manuel |
| `ListOptions.vue` | sıralama ve ilk giriş saati |
| `PersonRow.vue`, `PersonPanel.vue`, `ActivityList.vue` | satır, sağ panel, hareketler |
| `DayTimeline.vue` | B çizelgesi |

`utils/dayView.ts` yalnız çizim için türetir (cetvel dolulukları, çizelge parçaları,
özet sayıları) ve `stayMinutes` ile `lessonsFromMinutes` kurallarını kullanır.

## Korunanlar (kontrol listesi)

Canlı / Kesinti / Bekleniyor / Bağlantı kesik göstergesi ve açılır kutusu; durum
şeridi (kesinti > veri hatası > kamera); geçmiş gün şeridi ve "Bugüne dön"; birey
filtresi şeridi; deneme ve iptal uyarıları; tam ekran lisans engeli; güncelleme
şeridi; canlı giriş/çıkış bildirimi; yükleniyor, boş, hata; günlük ve aylık CSV;
tarih seçici; `dayTitle(snapshot)`; `useFreshList`; "Detayları göster" arkasındaki
TC, doğum tarihi ve engel kodu.

## Uygularken netleşenler

- Dar yerde maskeli ismin yalnız noktaları kısalır; baş ve son harfler hep görünür.
- Bireyler, manuel ve haftalık karşılaştırma veriyi beklemeden açılır (`await` yok),
  böylece "yükleniyor" görünümü gerçekten görünür.
- CSV hatası insan diliyle yazılır; teknik ayrıntı `title` içinde kalır.
- Safari'de saat alanı `inline-flex` kalmalı, boş saat `is-empty` ile okunur renkte.

## Sıra

1. Yazı tipi, renkler, Tailwind, ortak sınıflar; `utils/dayView.ts` ve testleri.
2. Menü, başlık, durum şeritleri.
3. Ana ekran, kişi satırı, sağ panel, kişi sayfası.
4. Takvim ayı ve gün çizelgesi.
5. İstatistik, bireyler, manuel, birey filtresi.
6. Ayarlar, kurulum, eşleştirme, telefon ekle, alttan açılan kutular.
7. `npx vitest run`, `npm run generate`, sahte veriyle 12 sayfa × telefon/masaüstü ×
   açık/koyu, ayrıca kesinti, geçmiş gün, boş ve lisans hâlleri.
