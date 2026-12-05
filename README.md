<div align="center">
  <img src="public/logo-horizontal.png" alt="Cloudio" width="220" />
  <p>
    Aplikasi streaming musik web dan PWA berbasis Next.js App Router dengan pemutar mobile-first, Cloudio AI DJ personal, deteksi lagu dari mikrofon maupun link TikTok/Reels/Shorts, lirik karaoke sinkron, simpan offline, dan unduh MP3 192 kbps.
  </p>
  <p>
    <a href="https://cloudio-music.vercel.app">Demo Langsung</a> ·
    <a href="#tampilan-aplikasi">Tampilan</a> ·
    <a href="#fitur-utama">Fitur</a> ·
    <a href="#menjalankan-di-lokal">Instalasi</a>
  </p>
</div>

![Beranda Cloudio Desktop](docs/screenshots/desktop-home.png)

## Fitur Utama

### Pemutaran Audio & PWA
- Pemutar audio penuh untuk desktop dan mobile dengan dukungan background playback, kontrol lock-screen (Media Session API), dan gestur swipe-down di layar penuh mobile.
- Preload lagu berikutnya secara bertahap (Range chunking ke Blob lokal) agar perpindahan lagu dan pemutaran saat layar terkunci tetap lancar.
- Bucket Offline berbasis IndexedDB untuk menyimpan lagu di perangkat dan memutarnya kembali tanpa koneksi internet.
- Manajemen antrean lengkap: shuffle, repeat track/queue, tambah ke antrean berikutnya, playlist lokal, dan riwayat pencarian berbasis item yang benar-benar dipilih.

### Cloudio AI DJ (Personal Mix)
- Membangun profil selera lokal di perangkat dari lagu yang diputar sampai selesai, penalti skip cepat di bawah 15 detik, playlist, simpanan offline, dan riwayat pencarian dengan peluruhan bobot 14 hari.
- Meracik antrean otomatis yang menyesuaikan waktu hari (*Morning*, *Afternoon*, *Evening*, *Late Night*) serta preset mood (*Fokus / Kerja*, *Lofi Santai*, *Nostalgia Galau*, *Night Drive*) atau prompt bebas melalui `/api/vibe`.

### Deteksi Lagu (Mikrofon & Link Sosial Media)
- Mengenali lagu yang diputar di sekitar melalui mikrofon perangkat (perekaman WAV 16 kHz mono) dan langsung mencocokkannya ke katalog Cloudio.
- Mendeteksi lagu dari tautan **TikTok**, **Instagram Reels**, dan **YouTube Shorts** baik lewat modal Deteksi Lagu maupun dengan langsung menempelkan link ke kolom pencarian.
- Tetap menganalisis sidik audio saat video menggunakan label *original sound*, lalu menampilkan tombol putar dan tambah ke antrean.

### Lirik Sinkron & Terjemahan
- Lirik sinkron (LRC) dari LRCLIB dengan mode karaoke layar penuh di mobile dan tampilan split kiri-kanan di desktop.
- Fokus baris aktif dengan blur kedalaman pada baris sekitar, tombol *Ikuti Lirik* untuk kembali ke posisi otomatis setelah menggulir, serta terjemahan lirik instan lewat `/api/lyrics/translate`.

### Unduh MP3 192 kbps
- Konversi audio ke MP3 stereo 192 kbps langsung di sisi klien menggunakan `@breezystack/lamejs` tanpa membebani server.
- Menyematkan tag ID3v2.3 lengkap (`TIT2` judul, `TPE1` artis, `TALB` album, dan `APIC` cover art) dan memanfaatkan data dari Bucket Offline bila lagu sudah tersimpan.

### Visual Dinamis & Keamanan
- Ekstraksi palet warna dari cover album lewat Canvas 24x24 dengan saturasi terkendali di atas tema warm charcoal (`#0c0c0d`) dan indikator equalizer live.
- Autentikasi server-to-server ke resolver dengan header `X-Resolver-Key`, redirect stream bertanda tangan HMAC-SHA256 (`exp` & `sig`), validasi origin same-site, header `Content-Security-Policy` dan `Permissions-Policy` (`microphone=(self)`), serta `Cache-Control: private, no-store` untuk endpoint personal.

## Tampilan Aplikasi

### Desktop

| Full Player & Lirik Sinkron | Pencarian & Profil Artis |
| :---: | :---: |
| ![Full Player dan Lirik Desktop](docs/screenshots/desktop-player-lyrics.png) | ![Pencarian Cloudio Desktop](docs/screenshots/desktop-search.png) |

<div align="center">
  <img src="docs/screenshots/desktop-recognize.png" alt="Modal Deteksi Lagu dari Mikrofon dan Link TikTok/Reels" width="85%" />
  <br />
  <sub>Modal Deteksi Lagu untuk mikrofon dan tautan TikTok, Instagram Reels, serta YouTube Shorts</sub>
</div>

### Mobile

<table>
  <tr>
    <td align="center" width="33%">
      <img src="docs/screenshots/mobile-home.png" alt="Beranda Cloudio Mobile" />
      <br />
      <sub>Beranda & Floating MiniPlayer</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/mobile-player.png" alt="Full Player Cloudio Mobile" />
      <br />
      <sub>Full Player & Warna Dinamis</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/mobile-lyrics.png" alt="Lirik Karaoke Cloudio Mobile" />
      <br />
      <sub>Lirik Karaoke Layar Penuh</sub>
    </td>
  </tr>
</table>

## Tech Stack

- **Framework:** Next.js 16.3.5 (App Router, Turbopack), React 19, TypeScript 5
- **Styling & Ikon:** Tailwind CSS 4, `clsx`, `lucide-react`
- **State & Penyimpanan:** Zustand 5, IndexedDB (Bucket Offline), `localStorage` (playlist, riwayat, profil selera)
- **Katalog & Audio:** `youtubei.js` (YouTube Music catalog) dengan fallback Audius, `@breezystack/lamejs` (MP3 encoder), Web Audio API, Media Session API, Service Worker PWA

## Struktur Proyek

```text
src/
├── app/
│   ├── album/[id]/          # Detail album (SSR + client player)
│   ├── artist/[id]/         # Detail artis & lagu populer
│   ├── track/[id]/          # Detail lagu & rekomendasi terkait
│   ├── library/             # Koleksi playlist & Bucket Offline
│   ├── search/              # Pencarian & auto-deteksi link TikTok/Reels/Shorts
│   ├── stream-vault/stream/ # Redirect stream bertanda tangan
│   └── api/                 # Endpoint internal Next.js
├── audio/                   # AudioManager, preload Range, Media Session, vault auth
├── components/              # Komponen UI (player, lirik, antrean, AI DJ, deteksi lagu)
├── features/search/         # Hook pencarian & deteksi URL
├── hooks/                   # useArtworkPalette, useOfflineStorage
├── music/                   # Provider katalog YouTube Music & Audius
├── player/                  # Wrapper audio engine & screen wake lock
├── services/                # MP3 export, recognizer, taste profile, offline storage, palette
└── stores/                  # Zustand store player & playlist
```

## Endpoint API

| Endpoint | Metode | Fungsi |
| :--- | :--- | :--- |
| `/api/search` | `GET` | Pencarian lagu, artis, dan album |
| `/api/vibe` | `GET` | Kurasi Cloudio AI DJ personal dan mood preset |
| `/api/recommendations` | `GET` | Rekomendasi antrean lanjutan berdasarkan lagu aktif |
| `/api/lyrics` | `GET` | Pengambilan lirik sinkron (LRCLIB) dan lirik teks |
| `/api/lyrics/translate` | `POST` | Terjemahan lirik baris per baris |
| `/api/recognize` | `POST` | Pengenalan lagu dari sampel WAV 16 kHz mono |
| `/api/recognize-url` | `POST` | Pengenalan lagu dari tautan TikTok, IG Reels, atau YT Shorts |
| `/api/resolve/[trackId]` | `GET` / `POST` | Resolusi metadata stream dan durasi terverifikasi |
| `/stream-vault/stream` | `GET` | Redirect stream audio tervalidasi ke resolver bertanda tangan |

## Menjalankan di Lokal

### Prasyarat
- Node.js 20 atau lebih baru
- Layanan Python audio resolver eksternal (untuk streaming audio dan pengenalan lagu)

### Langkah Instalasi

1. Clone repositori dan pasang dependency:

```bash
git clone https://github.com/asepirfans/cloudio.git
cd cloudio
npm install
```

2. Salin berkas contoh environment dan sesuaikan nilainya:

```bash
cp .env.example .env.local
```

Daftar variabel di `.env.local`:

| Variabel | Keterangan |
| :--- | :--- |
| `RESOLVER_SERVICE_URL` | URL dasar layanan resolver audio (hanya sisi server, jangan gunakan prefix `NEXT_PUBLIC_`) |
| `RESOLVER_API_KEY` | Kunci rahasia untuk header `X-Resolver-Key` pada panggilan server-to-server |
| `STREAM_SECRET` | Secret HMAC-SHA256 bersama untuk menandatangani URL redirect `/stream` |
| `STREAM_TOKEN_TTL` | Masa berlaku token stream dalam detik (default `600`) |

3. Jalankan server pengembangan:

```bash
npm run dev
```

Buka `http://localhost:3000` di browser.

4. Build produksi:

```bash
npm run build
npm start
```
