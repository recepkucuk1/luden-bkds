# "Saymaya devam et" düğmesi: tasarım

Tarih: 31 Aralık 2026. Durum: onaylandı, uygulandı, v0.9.2 ile yayınlanır.

## Sorun (denenerek doğrulandı)

Giriş ve çıkış kamerası bazen aynı çocuğu birkaç saniye arayla okuyor. Ana ekranın kuralı
"ilk okuma giriş, sonraki okuma çıkış" olduğu için çocuk "çıktı, 0 dk" görünüyor ve ders
saymayı bırakıyor. Dersin ortasında kameranın önünden geçen çocukta da aynısı oluyor.

Gerçek çıkış okununca süre ilk okumadan hesaplanıp kendiliğinden düzeliyor; eksik olan
yalnız aradaki canlı sayım.

## Karar

Hesap kuralı değişmez. Kartta bir düğme sayımı elle sürdürür. "Kullanıcıdan karar isteme"
ilkesinin bilinçli istisnasıdır: otomatik kural da önerildi (ilk 5 dakikadaki okumaları tek
giriş saymak, veli ekranındaki gibi), Recep yalnız düğmeyi seçti.

## Kural

| Durum | Davranış |
|---|---|
| Düğme kimde çıkar | Bugün çıkmış görünen öğrencide. Personelde ve geçmiş günde yok |
| Nerede | Telefonda kart açılınca, geniş ekranda sağ panelde. Kapalı satırda yok |
| Basılınca | Kişi yeniden "içeride"; süre ilk okumadan şu ana kadar işler |
| Sonraki kamera okuması | Sayım biter, o okuma çıkış sayılır. Düğme yeniden çıkar |
| "Saymayı durdur" | Basılmamış hâle döner |
| Sonradan eklenen eski okuma | Sayımı bitirmez; yalnız daha yeni okuma bitirir |
| Gün biter, çıkış okunmaz | Ertesi gün kayıt kameranın okumalarına döner; çıkış saati uydurulmaz |

Bilgisayar ve eşli telefonlar basabilir, hepsinde birden güncellenir. Uygulama yeniden
açılsa da sürer. Ana ekran, kişi sayfası, takvim, günlük ve aylık rapor aynı sayıyı gösterir.
Veli ekranı ve bildirimler değişmez. BKDS'deki resmî kayda dokunulmaz.

## Nasıl çalışır

Saklanan tek bilgi: kişi → sürdürülen okumanın saati. "Sürüyor mu?" sorusu her hesapta
yeniden sorulur: kişinin son okuması bu saatten yeni değilse evet. Bu yüzden yeni okuma
gelince ya da gün değişince silmeyi hatırlaması gereken bir yer yoktur.

Ekran, gördüğü son okumanın kimliğini gönderir. O sırada yeni bir okuma gelmişse sayım
sürmez; gerçek çıkışın üstüne yanlışlıkla basılamaz.

| Dosya | İş |
|---|---|
| `backend/src/services/keepCounting.ts` (yeni) | Kural ve veri klasöründe `keep-counting.json` (kişi kimliği ve saat; ad yok) |
| `backend/src/services/presence.ts` | Bugün için `lastExit` boş kalır, `isContinued` eklenir |
| `backend/src/routes/index.ts` | `POST /api/individuals/:uuid/keep-counting` ve `.../keep-counting/stop` |
| `frontend/components/KeepCounting.vue` (yeni) | Düğme, "Elle sürdürülüyor" yazısı ve durdurma |
| `frontend/utils/stay.ts` | Düğmenin kimde çıkacağı |
