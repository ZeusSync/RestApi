# Revinza API

REST API RevinzaBotz dengan Node.js + Express.

- **Web publik**: docs interaktif di `/` dan `/docs` (kategori, search, modal TRY
  dengan contoh cURL/Fetch/Node.js/Python), login Google, dashboard API key +
  kuota harian di `/dashboard`, profil di `/profile`, harga di `/harga`,
  panel owner di `/owner`.
- **Download + Search** (tahap 2): download TikTok tanpa watermark, metadata
  YouTube, ambil media dari link publik, search YouTube/lagu/lirik/Wikipedia/
  TikTok — tersedia di `/api/download/*`, `/api/search/*` dan versi
  `/api/v1/download/*`, `/api/v1/search/*`, semua di belakang API key + kuota.
- **v1** (`/api/v1/`): CRUD items, API key, rate limit, respons JSON konsisten.
- **Endpoint lama tetap hidup persis** seperti versi 1: `/api/maknalagu`,
  `/api/kacaurus`, `/api/ai`, `/api/tts`, `/api/dangerline`, dan halaman
  dokumentasi di `/`. Bentuk respons lamanya (`{ status, creator, result }`)
  tidak berubah, jadi bot yang sudah memakai tidak rusak.

## Struktur folder

```
revinza-api/
├── index.js                 # entry point (node index.js) + mount(app) untuk BaseBotz
├── ecosystem.config.cjs     # konfigurasi PM2 untuk VPS
├── .env.example             # contoh konfigurasi, salin jadi .env
├── package.json
├── data/                    # data/items.json dibuat otomatis saat runtime
├── docs/
│   ├── openapi.json         # spesifikasi OpenAPI 3.0 (juga di GET /api/v1/openapi.json)
│   └── DEPLOY.md            # panduan VPS Linux (PM2 / systemd / Nginx / panel)
├── examples/
│   └── fetch.js             # contoh pemakaian dengan fetch
├── src/
│   ├── app.js               # rakitan Express (helmet, cors, routes, error handler)
│   ├── config/env.js        # baca konfigurasi dari environment
│   ├── controllers/         # itemController, legacyController
│   ├── middleware/          # apiKey, rateLimit, validateItem, errorHandler
│   ├── routes/
│   │   ├── docs.js          # GET / halaman dokumentasi
│   │   ├── legacy.js        # /api/maknalagu dll
│   │   └── v1/              # /api/v1/health, /api/v1/items (CRUD)
│   ├── services/            # itemService (file JSON), legacyService (AI/TTS/lagu)
│   └── utils/               # ApiError, response, asyncHandler
└── tests/api.test.js        # npm test
```

## Jalanin lokal / VPS

Butuh Node.js 18+.

```bash
npm install --omit=dev
cp .env.example .env
# edit .env: isi API_KEY dengan key acak (openssl rand -hex 32)
npm start
```

Server jalan di `PORT` (default 3000). Di panel Pterodactyl, `SERVER_PORT`
otomatis dipakai kalau `PORT` kosong — startup command tetap `node index.js`,
tapi sekarang wajib `npm install` dulu karena memakai Express.
Panduan lengkap VPS (PM2/systemd/Nginx/HTTPS): [docs/DEPLOY.md](docs/DEPLOY.md).

## Autentikasi

Semua endpoint `/api/v1/*` kecuali `GET /api/v1/health` dan
`GET /api/v1/openapi.json` wajib API key. Endpoint lama juga wajib kalau
`API_KEY` diisi. Kirim lewat salah satu cara:

```http
x-api-key: <API_KEY>
Authorization: Bearer <API_KEY>
```

Endpoint lama juga masih menerima `?apikey=<API_KEY>` (cara lama).
Kalau `API_KEY` kosong di `.env`, autentikasi mati dan server memberi
peringatan saat start — jangan begitu di production.

## Format respons

v1 selalu konsisten:

```json
{
  "success": true,
  "creator": "Revinza",
  "message": "Item berhasil dibuat",
  "data": { }
}
```

Daftar item menambah `meta`: `{ "page": 1, "limit": 20, "total": 1, "totalPages": 1 }`.
Error:

```json
{
  "success": false,
  "creator": "Revinza",
  "message": "Item tidak ditemukan",
  "error": { "code": "NOT_FOUND" }
}
```

Kode error: `BAD_REQUEST` (400), `UNAUTHORIZED` (401), `NOT_FOUND` (404),
`PAYLOAD_TOO_LARGE` (413), `RATE_LIMITED` (429), `INTERNAL_ERROR` (500).

Rate limit: `/api/v1/*` default 100 request/menit/IP (atur di `.env`),
endpoint lama tetap 30/menit/IP seperti sebelumnya.

## Endpoint v1

Contoh di bawah memakai `BASE=http://localhost:3000` dan `KEY` = API key kamu.

### GET /api/v1/health — publik

```bash
curl $BASE/api/v1/health
```

```json
{ "success": true, "creator": "Revinza", "message": "Server berjalan",
  "data": { "status": "ok", "version": "2.0.0", "uptimeSeconds": 12, "timestamp": "2026-12-26T10:00:00.000Z" } }
```

### POST /api/v1/items — buat item

Body: `title` (wajib, maks 200), `description` (opsional, maks 5000),
`tags` (array teks, maks 20), `status` (`active` | `inactive`, default `active`).

```bash
curl -X POST $BASE/api/v1/items \
  -H "x-api-key: $KEY" -H "Content-Type: application/json" \
  -d '{"title":"Catatan pertama","description":"Isi catatan","tags":["umum"]}'
```

```js
const res = await fetch(`${BASE}/api/v1/items`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-api-key': KEY },
  body: JSON.stringify({ title: 'Catatan pertama', description: 'Isi catatan', tags: ['umum'] }),
});
const json = await res.json();
```

Respons `201`:

```json
{ "success": true, "creator": "Revinza", "message": "Item berhasil dibuat",
  "data": { "id": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d", "title": "Catatan pertama",
            "description": "Isi catatan", "tags": ["umum"], "status": "active",
            "createdAt": "2026-12-26T10:00:00.000Z", "updatedAt": "2026-12-26T10:00:00.000Z" } }
```

### GET /api/v1/items — daftar item

Query opsional: `page` (default 1), `limit` (default 20, maks 100),
`search` (judul/deskripsi/tag), `status`.

```bash
curl "$BASE/api/v1/items?page=1&limit=10&search=catatan" -H "x-api-key: $KEY"
```

```js
const res = await fetch(`${BASE}/api/v1/items?page=1&limit=10`, {
  headers: { 'x-api-key': KEY },
});
```

```json
{ "success": true, "creator": "Revinza", "message": "Daftar item berhasil diambil",
  "data": [ { "id": "...", "title": "Catatan pertama" } ],
  "meta": { "page": 1, "limit": 10, "total": 1, "totalPages": 1 } }
```

### GET /api/v1/items/:id — satu item

```bash
curl $BASE/api/v1/items/<id> -H "x-api-key: $KEY"
```

```js
const res = await fetch(`${BASE}/api/v1/items/${id}`, { headers: { 'x-api-key': KEY } });
```

Tidak ada → `404` `NOT_FOUND`.

### PUT /api/v1/items/:id — ganti seluruh field

`title` wajib; field yang tidak dikirim kembali ke default
(`description: ""`, `tags: []`, `status: "active"`).

```bash
curl -X PUT $BASE/api/v1/items/<id> \
  -H "x-api-key: $KEY" -H "Content-Type: application/json" \
  -d '{"title":"Judul baru","description":"Deskripsi baru","tags":["penting"],"status":"active"}'
```

```js
await fetch(`${BASE}/api/v1/items/${id}`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json', 'x-api-key': KEY },
  body: JSON.stringify({ title: 'Judul baru' }),
});
```

### PATCH /api/v1/items/:id — ubah sebagian field

```bash
curl -X PATCH $BASE/api/v1/items/<id> \
  -H "x-api-key: $KEY" -H "Content-Type: application/json" \
  -d '{"status":"inactive"}'
```

```js
await fetch(`${BASE}/api/v1/items/${id}`, {
  method: 'PATCH',
  headers: { 'Content-Type': 'application/json', 'x-api-key': KEY },
  body: JSON.stringify({ status: 'inactive' }),
});
```

### DELETE /api/v1/items/:id — hapus item

```bash
curl -X DELETE $BASE/api/v1/items/<id> -H "x-api-key: $KEY"
```

```js
await fetch(`${BASE}/api/v1/items/${id}`, {
  method: 'DELETE',
  headers: { 'x-api-key': KEY },
});
```

Respons `200` berisi data item yang baru dihapus.

### GET /api/v1/ dan GET /api/v1/openapi.json

`GET /api/v1/` (wajib API key) memberi daftar endpoint.
`GET /api/v1/openapi.json` (publik) memberi spesifikasi OpenAPI 3.0,
bisa diimpor ke Postman/Insomnia.

Contoh fetch lengkap yang bisa langsung dijalankan: `examples/fetch.js`.

## Endpoint Download + Search (tahap 2)

Semua wajib API key (master atau key user, kena kuota) dan rate limit.
Versi `/api/*` membalas bentuk lama `{ status, creator, result }`,
versi `/api/v1/*` bentuk `{ success, creator, message, data }`.
Parameter salah → `400`, sumber gagal → `422` dengan pesan jelas.

| Endpoint | Parameter | Hasil |
| --- | --- | --- |
| `GET /api/download/tiktok` | `url` link TikTok | video tanpa watermark, HD, audio, cover, slide foto, statistik |
| `GET /api/download/youtube` | `url` link YouTube | judul, channel, thumbnail HD, embedUrl (tanpa link file langsung — YouTube tidak menyediakannya secara publik) |
| `GET /api/download/media` | `url` halaman publik | gambar/video dari og tags + media di halaman |
| `GET /api/search/youtube` | `q`, `limit` maks 25 | video: judul, channel, durasi, views, thumbnail |
| `GET /api/download/lagu` (alias `/api/play`) | `q` judul+artis | lagu FULL: judul, artis, durasi, thumbnail, `audioUrl` proxy bertanda tangan 2 jam (maks 15 menit/25 MB) |
| `GET /api/search/lagu` | `q`, `limit` | lagu: artis, album, cover, preview audio 30 detik |
| `GET /api/search/lirik` | `q`, `limit` | lirik lengkap (LRCLIB) |
| `GET /api/search/wikipedia` | `q`, `limit` | artikel Wikipedia bahasa Indonesia |
| `GET /api/search/tiktok` | `q`, `limit` | video TikTok + link play (sumber kadang menolak IP tertentu) |

Ganti awalan `/api/` jadi `/api/v1/` untuk versi v1-nya.

```bash
curl "$BASE/api/download/tiktok?url=https://vm.tiktok.com/xxxxxx/" -H "x-api-key: $KEY"
curl "$BASE/api/v1/search/youtube?q=lofi%20hip%20hop&limit=5" -H "x-api-key: $KEY"
curl "$BASE/api/search/lagu?q=danger%20line" -H "x-api-key: $KEY"
```

```js
const res = await fetch(`${BASE}/api/v1/search/lirik?q=danger+line+avenged+sevenfold`, {
  headers: { 'x-api-key': KEY },
});
const json = await res.json();
```

Catatan jujur: download Instagram/Facebook khusus belum dibangun karena
butuh login/anti-bot; halaman publiknya masih bisa dicoba lewat
`/api/download/media`. Search TikTok memakai sumber yang sama dengan plugin
bot; dari sebagian IP sumber itu menolak (HTTP 403), endpoint membalas
error jelas, bukan data palsu.

## Endpoint lama (tidak berubah)

Semua respons JSON bentuknya `{ status, creator, result }`.

- `GET /` — halaman dokumentasi
- `GET /api/maknalagu?q=Danger Line Avenged Sevenfold` — naskah kisah/makna lagu + info lagu
- `GET /api/kacaurus?q=pintu kecil di rumah nenek` — naskah cerita pendek dari ide
- `GET /api/ai?q=halo` — AI chat bahasa Indonesia
- `GET /api/tts?text=halo dunia&lang=id` — audio MP3 text-to-speech
- `GET /api/dangerline` — naskah Danger Line

```bash
curl "$BASE/api/maknalagu?q=Danger%20Line%20Avenged%20Sevenfold" -H "x-api-key: $KEY"
# cara lama juga bisa:  curl "$BASE/api/ai?q=halo&apikey=$KEY"
```

## Catatan

- Data CRUD disimpan di `data/items.json` (tulis atomik, aman untuk satu
  instance). Jangan jalanin dua instance berbagi file yang sama; kalau nanti
  butuh skala lebih, ganti `src/services/itemService.js` ke database —
  controller dan route tidak perlu berubah.
- Naskah AI diambil dari beberapa upstream gratis bergantian; kalau semuanya
  sibuk, endpoint tetap membalas naskah template (field `sumber: "template"`).
- Tes: `npm test` (memakai folder data sementara, tidak menyentuh data asli).


## Web publik: login, kuota, paket

Login Google di `/dashboard` membuat akun + API key otomatis
(`revinza_key` + 8 karakter, disimpan sebagai hash, tampil sekali).

| Paket | Harga | Kuota | API key |
| --- | --- | --- | --- |
| Free | Rp0 | 250 request/hari | 1, otomatis |
| Premium | Rp7.000/bulan | 1.000 request/hari | 3, bisa custom `revinza_kata` |
| VIP | Rp20.000/bulan | 10.000 request/hari | 10, bisa custom `revinza_kata` |

Kuota reset jam 00:00 WIB, request gagal tidak mengurangi kuota.
Respons ber-key user membawa header `X-Quota-Limit`, `X-Quota-Used`,
`X-Quota-Left`. Master key dari `API_KEY` di `.env` tetap jalan tanpa kuota.
Pembayaran otomatis QRIS belum dipasang — pembelian sementara lewat Telegram
owner, paket diaktifkan dari panel owner `/owner` (statistik, atur paket
per bulan, tambah saldo limit, daftar user; email yang belum login bisa
dikasih paket/limit dulu).

Setup pemilik di `.env` server (lihat `.env.example`): buat OAuth Client ID
tipe Web application di Google Cloud Console dengan Authorized redirect URI
`https://api.revinzabotz.eu.cc/auth/google/callback`, isi
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SESSION_SECRET`,
`OWNER_EMAILS`, dan `REQUIRE_API_KEY=1`, lalu restart.
Data user ada di `data/users.json` (mode 0600, jangan commit).

## Tahap 3: Canvas, Stalker, Tools, AI Image (v2.3.0)

Semua endpoint di bawah ada versi `/api/...` dan `/api/v1/...`, di belakang
API key + kuota + rate limit yang sama.

| Kategori | Endpoint | Keterangan |
| --- | --- | --- |
| Canvas | `GET /api/canvas/quote?text=&author=` | Kartu quote SVG 1080x1080 lokal (`&format=svg` = gambar langsung) |
| Canvas | `GET /api/canvas/profile?name=&username=&bio=` | Kartu profil SVG |
| Canvas | `GET /api/canvas/welcome?name=&group=` | Kartu welcome SVG |
| Canvas | `GET /api/canvas/lyric?judul=&lirik=&artis=` | Kartu lirik SVG |
| Canvas | `GET /api/canvas/nowplaying?title=&artist=` | Kartu now playing SVG |
| Canvas | `GET /api/canvas/fakecall?name=&duration=` | Layar panggilan masuk generik SVG |
| Stalker | `GET /api/stalker/github?username=` | Profil GitHub publik (API resmi) |
| Stalker | `GET /api/stalker/roblox?username=` | Profil Roblox publik (API resmi) |
| Stalker | `GET /api/stalker/telegram?username=` | Info publik t.me |
| Stalker | `GET /api/stalker/tiktok?username=` | Profil TikTok publik (sumber kadang menolak per-IP) |
| AI Image | `GET /api/ai/image?prompt=` | Gambar AI dari prompt |
| Download | `GET /api/download/instagram?url=` | Media IG yang tampil publik saja |
| Search | `GET /api/search/deezer?q=` | Cari lagu Deezer + preview |
| Search | `GET /api/search/spotify?url=` | Info track/album Spotify (oEmbed resmi) |
| Tools | `GET /api/tools/base64?text=&mode=` | Encode/decode Base64 |
| Tools | `GET /api/tools/hash?text=&algo=` | md5/sha1/sha256/sha512 |
| Tools | `GET /api/tools/uuid` | UUID acak |
| Tools | `GET /api/tools/password?length=` | Password acak kuat |
| Tools | `GET /api/tools/qrcode?text=` | Gambar QR code |
| Tools | `GET /api/tools/whois?domain=` | Whois domain via RDAP |
| Tools | `POST /api/tools/shortlink` | Buat shortlink (`{url, custom}`), redirect `/s/<code>` |
| Tools | `GET /api/tools/shortlink?code=` | Statistik shortlink |
| Sistem | `GET /api/status`, `GET /api/riwayat` | Status + riwayat hit (publik) |

```bash
curl "$BASE/api/canvas/quote?text=tetap%20semangat&author=Revinza" -H "x-api-key: <key>"
curl "$BASE/api/stalker/github?username=ZeusSync" -H "x-api-key: <key>"
```

### Checkout / order

`POST /api/checkout` (login) membuat order limit (Rp1.000/50, kelipatan 50,
maks 5.000) atau paket Premium/VIP (7-90 hari). Tanpa provider pembayaran
asli di `.env`, order berstatus `pending_manual`: user bayar manual ke owner,
owner menandai `POST /api/owner/orders/:id/paid`, baru limit/paket ditambah.
`GET /api/checkout/:id` dan `GET /api/orders` untuk status/riwayat order.
QRIS otomatis **belum** jalan — jangan klaim otomatis sebelum provider +
webhook asli dipasang dan diverifikasi (`PAYMENT_PROVIDER`/`PAYMENT_API_KEY`
di `.env.example`).

### Parity fungsi API publik (v2.4.0)

Fungsi disamakan dengan pola REST API publik sejenis, kode dan branding
Revinza sendiri, tampilan hitam glass. Endpoint tersedia di `/api/...`,
`/api/v1/...`, dan alias root `/download/...`, `/search/...`, `/tools/...`,
`/canvas/...`, `/stalker/...`, `/ai/...` (API key + kuota sama).

- Download: TikTok, Instagram, YouTube metadata+audio full,
  `ytdownload` MP4 360/480/720 (stream bertanda tangan, maks 15 menit/25 MB,
  kualitas aktual dilaporkan apa adanya; 480/720 bisa butuh `ffmpeg` server),
  `ytmusik` audio full m4a/webm (bukan transcode MP3, field `mp3:null` jujur).
- Search: YouTube/ytsearch, lagu, lirik, Wikipedia, TikTok, Deezer, Spotify
  (query + link), Template Viral, Auralys (search/detail/lyric), Pinterest
  (search/download; sumber bisa menolak IP server -> 503 jujur).
- Tools: base64, hash, uuid, password, qrcode, whois, shortlink + statistik,
  AM Finder, TempMail (provider publik bisa menolak IP server -> 503 jujur),
  HD upload (ffmpeg lokal, bukan AI upscale), RemoveBG upload (butuh
  `REMOVE_BG_API_KEY` sendiri, tanpa itu 503 jujur).
- Canvas SVG hitam glass: quote/profile/welcome/lyric/nowplaying/fakecall,
  lyricdev, cardisplay, fakeff, nanobanana, imgtoimg, ktj, fakecallandro,
  fakecallios, igqc, postig, ttqc, igstory, spotifycover, profile-yt,
  posterlagu, meme-hamburger (+ status job `:id` untuk lyricdev/posterlagu/
  meme-hamburger). Hasil SVG/animasi SVG, bukan MP4; editimg/imgtoimg filter
  lokal berlabel jujur, text2img AI image.
- Stalker: GitHub, Roblox (groups/badges/games/presence/history publik),
  Telegram, TikTok, X, Threads, Instagram, Free Fire, Mobile Legends.
  Field yang tidak publik `null` + catatan; nickname FF/ML hanya bila
  validator publik/env validator menjawab, tidak dikarang.
- Halaman: docs kategori + TRY (cURL/JavaScript/Fetch/Node.js/Python/PHP,
  salin endpoint/response), dashboard API key, `/beli` + `/harga`,
  `/riwayat`, `/profile` (foto/nama custom, masa aktif, countdown reset),
  `/system` + hamburger System Info Server, `/owner` (statistik detail,
  grafik 7 hari sejak pencatatan dipasang, audit, atur paket/limit/token,
  tandai order paid), `/installpanel`, `/subdomain`, `/panelfree`.
- Checkout limit Rp1.000/50 (maks 5.000) dan Premium/VIP 7-90 hari.
  QRIS otomatis belum aktif: env provider saja tidak cukup, perlu integrasi
  webhook provider asli terverifikasi; order tetap `pending_manual`.
- Subdomain butuh `CF_API_TOKEN` + zone Cloudflare Rev; panel free butuh
  `PANEL_URL`/`PANEL_PTLA`/`PANEL_PTLC` + egg/location panel Rev (token
  ledger/referral/ad jalan lokal, token tidak dipotong bila server gagal
  dibuat); install panel menerima permintaan tanpa password VPS dan
  instalasi dikerjakan owner. Semua nama env ada di `.env.example`.
