# RichSub

**RichSub**, Aegisub'ın eski arayüzüne modern, hızlı ve Türkçe anime çeviri/redakte iş akışına uygun bir alternatif olarak geliştirilen **ASS/SSA altyazı editörüdür**.

## Öne Çıkan Özellikler

- **Gerçek Native `libass` Render Motoru**: C++ ile yazılmış yerel `richsub-assd` motoru sayesinde `\pos`, `\move`, `\fad`, `\t`, `\p1` vektör çizimler ve MKV gömülü fontlar `mpv` ile birebir aynı kalitede çizilir.
- **MKV & Video Desteği**: MKV sürükle-bırak ile gömülü altyazı izi seçme, gömülü fontları otomatik yükleme, kayıpsız hızlı remux, kare-kare adım ve keyframe atlama (`Shift+←/→`).
- **Otomatik Eşitlenen Çeviri & Redakte Modu**: Açıldığında mevcut çeviriyle otomatik eşitlenir; kesin Türkçe yazım hatalarını, noktalama/boşluk yanlışlarını, kısa süre / yüksek CPS ve taşan satırları algılayıp tek tık **Düzelt** sunar.
- **RichSub İmza Yazı Stili & 11 Hazır Stil Galerisi**: Varsayılan olarak yüksek okunabilirlikli `Open Sans SemiBold` RichSub stili ve tek tıkla uygulanabilen 11 hazır anime altyazı stili.
- **Tek Tık RichPanel**: Animasyonlu `RichPanel` kredi şablonu enjektörü.
- **Kayıpsız ASS & SRT**: `[Script Info]`, `[V4+ Styles]`, `[Events]`, `[Aegisub Project Garbage]` tam uyumlu; ASS Farklı Kaydet (`Ctrl+Shift+S`), SRT dışa aktarım, otomatik yedekleme ve kaydedilmemiş çıkış uyarısı.

## İndirme (Windows `.exe` & Linux `.AppImage`)

Hazır kurulum ve taşınabilir sürümleri [Releases](../../releases) sayfasından indirebilirsin:
- **Windows**: `RichSub-Setup-*.exe` (kurulum) veya `RichSub-Portable-*.exe` (kurulumsuz)
- **Linux**: `RichSub-*-linux-x64.AppImage`

## Kısayollar

| Kısayol | İşlev |
| --- | --- |
| `Ctrl+O` / `Ctrl+S` / `Ctrl+Shift+S` | Aç / Kaydet / ASS Farklı Kaydet |
| `Ctrl+Z` / `Ctrl+Y` | Geri Al / İleri Al |
| `Ctrl+P` veya `Space` | Video Oynat / Duraklat |
| `Alt+←` / `Alt+→` | Önceki / Sonraki Kare |
| `Shift+←` / `Shift+→` | Önceki / Sonraki Keyframe |
| `Ctrl+1` / `Ctrl+2` | Satır Başına / Sonuna Git |
| `Ctrl+3` / `Ctrl+4` | Başlangıcı / Bitişi Video Karesine Eşitle |
| `Ctrl+I` / `Ctrl+H` | Zaman Kaydır (Süre/Kare) / Bul ve Değiştir |
| `Enter` / `Shift+Enter` / `Ctrl+Enter` | Sonraki Satır / `\N` Ekle / Redakte Onayla |

## Geliştirme

```bash
npm install
npm run build
npm start
```

Linux üzerinde yerel AppImage oluşturmak için:
```bash
npm run dist:linux
```
