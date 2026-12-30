'use strict';

// Katalog endpoint untuk GET /api/docs (publik).
// Samakan dengan daftar ENDPOINTS di public/index.html bila endpoint berubah.
module.exports = [
  {
    "cat": "AI",
    "method": "GET",
    "path": "/api/ai",
    "title": "AI Chat",
    "desc": "Tanya AI, dijawab bahasa Indonesia.",
    "params": [
      {
        "name": "q",
        "label": "Pertanyaan",
        "example": "halo, apa kabar?",
        "required": true
      }
    ]
  },
  {
    "cat": "Musik & Cerita",
    "method": "GET",
    "path": "/api/maknalagu",
    "title": "Makna Lagu",
    "desc": "Naskah kisah dan makna lagu + info lagu (album, tahun, cover).",
    "params": [
      {
        "name": "q",
        "label": "Judul lagu + artis",
        "example": "Danger Line Avenged Sevenfold",
        "required": true
      }
    ]
  },
  {
    "cat": "Musik & Cerita",
    "method": "GET",
    "path": "/api/kacaurus",
    "title": "Cerita Kacaurus",
    "desc": "Naskah cerita pendek hangat dari ide kamu.",
    "params": [
      {
        "name": "q",
        "label": "Ide cerita",
        "example": "pintu kecil di rumah nenek",
        "required": true
      }
    ]
  },
  {
    "cat": "Musik & Cerita",
    "method": "GET",
    "path": "/api/dangerline",
    "title": "Danger Line",
    "desc": "Naskah kisah Danger Line — Avenged Sevenfold, siap dibacakan.",
    "params": []
  },
  {
    "cat": "Musik & Cerita",
    "method": "GET",
    "path": "/api/tts",
    "title": "Text to Speech",
    "desc": "Ubah teks jadi audio MP3. Hasilnya bisa langsung diputar di sini.",
    "params": [
      {
        "name": "text",
        "label": "Teks",
        "example": "halo dunia, ini Revinza API",
        "required": true
      },
      {
        "name": "lang",
        "label": "Bahasa",
        "example": "id"
      }
    ],
    "audio": true
  },
  {
    "cat": "Download",
    "method": "GET",
    "path": "/api/download/tiktok",
    "title": "Download TikTok",
    "desc": "Ambil video TikTok tanpa watermark + HD + audio + cover dari link. Slide foto juga didukung.",
    "params": [
      {
        "name": "url",
        "label": "Link TikTok",
        "example": "https://www.tiktok.com/@tiktok/video/7106594312292453675",
        "required": true
      }
    ]
  },
  {
    "cat": "Download",
    "method": "GET",
    "path": "/api/download/youtube",
    "title": "Download YouTube",
    "desc": "Download YouTube: judul, channel, thumbnail HD, link embed, plus audio FULL siap kirim ke WhatsApp (audio/audioUrl, berlaku 2 jam). Maks 15 menit / 25 MB.",
    "params": [
      {
        "name": "url",
        "label": "Link YouTube",
        "example": "https://youtu.be/dQw4w9WgXcQ",
        "required": true
      }
    ]
  },
  {
    "cat": "Download",
    "method": "GET",
    "path": "/api/download/lagu",
    "title": "Play Lagu Full",
    "desc": "Cari lagu dan ambil audio FULL (bukan preview 30 detik): judul, artis, durasi, thumbnail, link audio siap kirim ke WhatsApp. Alias: /api/play. Maks 15 menit / 25 MB.",
    "params": [
      {
        "name": "q",
        "label": "Judul lagu + artis",
        "example": "dear god avenged sevenfold",
        "required": true
      }
    ]
  },
  {
    "cat": "Download",
    "method": "GET",
    "path": "/api/download/media",
    "title": "Ambil Media dari Link",
    "desc": "Ambil gambar/video dari halaman publik apa pun (og:image, og:video, media di halaman).",
    "params": [
      {
        "name": "url",
        "label": "URL halaman",
        "example": "https://example.com",
        "required": true
      }
    ]
  },
  {
    "cat": "Search",
    "method": "GET",
    "path": "/api/search/youtube",
    "title": "Search YouTube",
    "desc": "Cari video YouTube: judul, channel, durasi, views, thumbnail.",
    "params": [
      {
        "name": "q",
        "label": "Kata kunci",
        "example": "lofi hip hop",
        "required": true
      },
      {
        "name": "limit",
        "label": "Jumlah hasil",
        "example": "10"
      }
    ]
  },
  {
    "cat": "Search",
    "method": "GET",
    "path": "/api/search/lagu",
    "title": "Search Lagu",
    "desc": "Cari lagu: artis, album, cover, dan preview audio 30 detik.",
    "params": [
      {
        "name": "q",
        "label": "Judul/artis",
        "example": "danger line",
        "required": true
      },
      {
        "name": "limit",
        "label": "Jumlah hasil",
        "example": "10"
      }
    ]
  },
  {
    "cat": "Search",
    "method": "GET",
    "path": "/api/search/lirik",
    "title": "Search Lirik",
    "desc": "Cari lirik lagu lengkap dari LRCLIB.",
    "params": [
      {
        "name": "q",
        "label": "Judul + artis",
        "example": "danger line avenged sevenfold",
        "required": true
      },
      {
        "name": "limit",
        "label": "Jumlah hasil",
        "example": "5"
      }
    ]
  },
  {
    "cat": "Search",
    "method": "GET",
    "path": "/api/search/wikipedia",
    "title": "Search Wikipedia",
    "desc": "Cari artikel Wikipedia bahasa Indonesia.",
    "params": [
      {
        "name": "q",
        "label": "Kata kunci",
        "example": "jakarta",
        "required": true
      },
      {
        "name": "limit",
        "label": "Jumlah hasil",
        "example": "5"
      }
    ]
  },
  {
    "cat": "Search",
    "method": "GET",
    "path": "/api/search/tiktok",
    "title": "Search TikTok",
    "desc": "Cari video TikTok dari kata kunci. Sumbernya kadang menolak dari IP tertentu; kalau ditolak, error-nya jelas.",
    "params": [
      {
        "name": "q",
        "label": "Kata kunci",
        "example": "kucing lucu",
        "required": true
      },
      {
        "name": "limit",
        "label": "Jumlah hasil",
        "example": "10"
      }
    ]
  },
  {
    "cat": "Tools",
    "method": "GET",
    "path": "/api/scrape",
    "title": "Scrape Halaman",
    "desc": "Ambil judul, deskripsi, gambar, video, dan isi halaman publik dari sebuah link.",
    "params": [
      {
        "name": "url",
        "label": "URL halaman",
        "example": "https://example.com",
        "required": true
      }
    ]
  },
  {
    "cat": "Tools",
    "method": "GET",
    "path": "/api/v1/scrape",
    "title": "Scrape Halaman (v1)",
    "desc": "Versi v1 dari scrape, format respons { success, message, data }.",
    "params": [
      {
        "name": "url",
        "label": "URL halaman",
        "example": "https://example.com",
        "required": true
      }
    ]
  },
  {
    "cat": "Data",
    "method": "GET",
    "path": "/api/v1/items",
    "title": "Daftar Item",
    "desc": "Ambil daftar item dengan pagination dan pencarian.",
    "params": [
      {
        "name": "page",
        "label": "Halaman",
        "example": "1"
      },
      {
        "name": "limit",
        "label": "Per halaman",
        "example": "10"
      },
      {
        "name": "search",
        "label": "Cari kata",
        "example": ""
      },
      {
        "name": "status",
        "label": "Status (active/inactive)",
        "example": ""
      }
    ]
  },
  {
    "cat": "Data",
    "method": "POST",
    "path": "/api/v1/items",
    "title": "Buat Item",
    "desc": "Buat item baru. Field title wajib.",
    "params": [],
    "body": {
      "title": "Catatan pertama",
      "description": "Dibuat dari docs Revinza API",
      "tags": [
        "umum"
      ],
      "status": "active"
    }
  },
  {
    "cat": "Data",
    "method": "GET",
    "path": "/api/v1/items/:id",
    "title": "Ambil Item",
    "desc": "Ambil satu item dari id-nya.",
    "params": [
      {
        "name": "id",
        "label": "ID item",
        "example": "",
        "required": true,
        "inPath": true
      }
    ]
  },
  {
    "cat": "Data",
    "method": "PUT",
    "path": "/api/v1/items/:id",
    "title": "Ganti Item",
    "desc": "Ganti seluruh field item. Yang tidak dikirim kembali ke default.",
    "params": [
      {
        "name": "id",
        "label": "ID item",
        "example": "",
        "required": true,
        "inPath": true
      }
    ],
    "body": {
      "title": "Judul baru",
      "description": "Deskripsi baru",
      "tags": [
        "penting"
      ],
      "status": "active"
    }
  },
  {
    "cat": "Data",
    "method": "PATCH",
    "path": "/api/v1/items/:id",
    "title": "Ubah Item",
    "desc": "Ubah sebagian field item saja.",
    "params": [
      {
        "name": "id",
        "label": "ID item",
        "example": "",
        "required": true,
        "inPath": true
      }
    ],
    "body": {
      "status": "inactive"
    }
  },
  {
    "cat": "Data",
    "method": "DELETE",
    "path": "/api/v1/items/:id",
    "title": "Hapus Item",
    "desc": "Hapus item. Respons berisi data item yang baru dihapus.",
    "params": [
      {
        "name": "id",
        "label": "ID item",
        "example": "",
        "required": true,
        "inPath": true
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "GET",
    "path": "/api/canvas/quote",
    "title": "Canvas Quote",
    "desc": "Gambar kartu quote SVG 1080x1080 dibuat lokal. Tambah &format=svg untuk gambar langsung.",
    "params": [
      {
        "name": "text",
        "label": "Teks quote",
        "example": "tetap semangat bro",
        "required": true
      },
      {
        "name": "author",
        "label": "Penulis",
        "example": "Revinza"
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "GET",
    "path": "/api/canvas/profile",
    "title": "Canvas Profile",
    "desc": "Kartu profil SVG dari nama, username, dan bio.",
    "params": [
      {
        "name": "name",
        "label": "Nama",
        "example": "Revinza",
        "required": true
      },
      {
        "name": "username",
        "label": "Username",
        "example": "revinza",
        "required": true
      },
      {
        "name": "bio",
        "label": "Bio",
        "example": "developer bot WhatsApp"
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "GET",
    "path": "/api/canvas/welcome",
    "title": "Canvas Welcome",
    "desc": "Kartu selamat datang SVG untuk member baru.",
    "params": [
      {
        "name": "name",
        "label": "Nama member",
        "example": "Rev",
        "required": true
      },
      {
        "name": "group",
        "label": "Nama grup",
        "example": "RevinzaBotz"
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "GET",
    "path": "/api/canvas/lyric",
    "title": "Canvas Lirik",
    "desc": "Kartu lirik SVG dari judul + potongan lirik.",
    "params": [
      {
        "name": "judul",
        "label": "Judul lagu",
        "example": "Danger Line",
        "required": true
      },
      {
        "name": "lirik",
        "label": "Potongan lirik",
        "example": "...",
        "required": true
      },
      {
        "name": "artis",
        "label": "Artis",
        "example": "Avenged Sevenfold"
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "GET",
    "path": "/api/canvas/nowplaying",
    "title": "Canvas Now Playing",
    "desc": "Kartu lagu yang sedang diputar (SVG).",
    "params": [
      {
        "name": "title",
        "label": "Judul lagu",
        "example": "Danger Line",
        "required": true
      },
      {
        "name": "artist",
        "label": "Artis",
        "example": "Avenged Sevenfold"
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "GET",
    "path": "/api/canvas/fakecall",
    "title": "Canvas Fake Call",
    "desc": "Gambar layar panggilan masuk generik (SVG).",
    "params": [
      {
        "name": "name",
        "label": "Nama penelepon",
        "example": "Revinza",
        "required": true
      },
      {
        "name": "duration",
        "label": "Durasi",
        "example": "01:23"
      }
    ]
  },
  {
    "cat": "Stalker",
    "method": "GET",
    "path": "/api/stalker/github",
    "title": "Stalk GitHub",
    "desc": "Profil GitHub publik: bio, followers, repo, avatar.",
    "params": [
      {
        "name": "username",
        "label": "Username GitHub",
        "example": "ZeusSync",
        "required": true
      }
    ]
  },
  {
    "cat": "Stalker",
    "method": "GET",
    "path": "/api/stalker/roblox",
    "title": "Stalk Roblox",
    "desc": "Profil Roblox publik: display name, avatar, friends/followers.",
    "params": [
      {
        "name": "username",
        "label": "Username/ID Roblox",
        "example": "Builderman",
        "required": true
      }
    ]
  },
  {
    "cat": "Stalker",
    "method": "GET",
    "path": "/api/stalker/telegram",
    "title": "Stalk Telegram",
    "desc": "Info publik Telegram: nama, bio, avatar, musik profil bila tampil publik. Nomor hanya bila ditulis di bio publik.",
    "params": [
      {
        "name": "username",
        "label": "Username Telegram",
        "example": "RevinzaHy",
        "required": true
      }
    ]
  },
  {
    "cat": "Stalker",
    "method": "GET",
    "path": "/api/stalker/tiktok",
    "title": "Stalk TikTok",
    "desc": "Profil TikTok publik. Sumbernya kadang menolak dari IP tertentu; error-nya jelas.",
    "params": [
      {
        "name": "username",
        "label": "Username TikTok",
        "example": "tiktok",
        "required": true
      }
    ]
  },
  {
    "cat": "AI Image",
    "method": "GET",
    "path": "/api/ai/image",
    "title": "AI Image",
    "desc": "Buat gambar AI dari prompt, URL gambar dikembalikan.",
    "params": [
      {
        "name": "prompt",
        "label": "Prompt gambar",
        "example": "kucing lucu pakai hoodie",
        "required": true
      },
      {
        "name": "width",
        "label": "Lebar",
        "example": "1024"
      },
      {
        "name": "height",
        "label": "Tinggi",
        "example": "1024"
      }
    ]
  },
  {
    "cat": "Download",
    "method": "GET",
    "path": "/api/download/instagram",
    "title": "Download Instagram",
    "desc": "Ambil media postingan Instagram yang tampil publik. Private/login wall tidak bisa.",
    "params": [
      {
        "name": "url",
        "label": "Link Instagram",
        "example": "https://www.instagram.com/p/xxxx/",
        "required": true
      }
    ]
  },
  {
    "cat": "Search",
    "method": "GET",
    "path": "/api/search/deezer",
    "title": "Search Deezer",
    "desc": "Cari lagu di Deezer: cover, durasi, preview audio.",
    "params": [
      {
        "name": "q",
        "label": "Judul/artis",
        "example": "danger line",
        "required": true
      },
      {
        "name": "limit",
        "label": "Jumlah hasil",
        "example": "10"
      }
    ]
  },
  {
    "cat": "Tools",
    "method": "GET",
    "path": "/api/tools/base64",
    "title": "Base64",
    "desc": "Encode/decode teks ke Base64.",
    "params": [
      {
        "name": "text",
        "label": "Teks",
        "example": "halo dunia",
        "required": true
      },
      {
        "name": "mode",
        "label": "encode/decode",
        "example": "encode"
      }
    ]
  },
  {
    "cat": "Tools",
    "method": "GET",
    "path": "/api/tools/hash",
    "title": "Hash",
    "desc": "Hash teks: md5, sha1, sha256, sha512.",
    "params": [
      {
        "name": "text",
        "label": "Teks",
        "example": "halo dunia",
        "required": true
      },
      {
        "name": "algo",
        "label": "Algoritma",
        "example": "sha256"
      }
    ]
  },
  {
    "cat": "Tools",
    "method": "GET",
    "path": "/api/tools/uuid",
    "title": "UUID Generator",
    "desc": "Buat UUID acak.",
    "params": []
  },
  {
    "cat": "Tools",
    "method": "GET",
    "path": "/api/tools/password",
    "title": "Password Generator",
    "desc": "Buat password acak kuat.",
    "params": [
      {
        "name": "length",
        "label": "Panjang",
        "example": "16"
      }
    ]
  },
  {
    "cat": "Tools",
    "method": "GET",
    "path": "/api/tools/qrcode",
    "title": "QR Code",
    "desc": "Buat gambar QR code dari teks/link.",
    "params": [
      {
        "name": "text",
        "label": "Isi QR",
        "example": "https://revinzabotz.eu.cc",
        "required": true
      },
      {
        "name": "size",
        "label": "Ukuran px",
        "example": "300"
      }
    ]
  },
  {
    "cat": "Tools",
    "method": "GET",
    "path": "/api/tools/whois",
    "title": "Whois Domain",
    "desc": "Info domain via RDAP: registrar, status, nameserver, tanggal.",
    "params": [
      {
        "name": "domain",
        "label": "Domain",
        "example": "revinzabotz.eu.cc",
        "required": true
      }
    ]
  },
  {
    "cat": "Tools",
    "method": "POST",
    "path": "/api/tools/shortlink",
    "title": "Buat Shortlink",
    "desc": "Bikin shortlink sendiri, redirect di /s/<code>.",
    "params": [],
    "body": {
      "url": "https://revinzabotz.eu.cc",
      "custom": "rev"
    }
  },
  {
    "cat": "Tools",
    "method": "GET",
    "path": "/api/tools/shortlink",
    "title": "Statistik Shortlink",
    "desc": "Lihat tujuan + jumlah klik shortlink.",
    "params": [
      {
        "name": "code",
        "label": "Kode",
        "example": "rev",
        "required": true
      }
    ]
  },
  {
    "cat": "Download",
    "method": "GET",
    "path": "/api/download/ytdownload",
    "title": "Download YouTube MP4",
    "desc": "Video YouTube publik MP4 quality 360/480/720, maks 15 menit/25 MB, link stream bertanda tangan. Alias root: /download/ytdownload.",
    "params": [
      {
        "name": "url",
        "label": "Link YouTube",
        "example": "https://youtu.be/dQw4w9WgXcQ",
        "required": true
      },
      {
        "name": "quality",
        "label": "360/480/720",
        "example": "360"
      }
    ]
  },
  {
    "cat": "Download",
    "method": "GET",
    "path": "/api/download/ytmusik",
    "title": "Download YouTube Musik",
    "desc": "Audio full YouTube (m4a/webm, bukan transcode MP3). Alias root: /download/ytmusik.",
    "params": [
      {
        "name": "url",
        "label": "Link YouTube",
        "example": "https://youtu.be/dQw4w9WgXcQ",
        "required": true
      }
    ]
  },
  {
    "cat": "Search",
    "method": "GET",
    "path": "/api/search/spotify",
    "title": "Search Spotify",
    "desc": "Cari track/album/artist Spotify, atau info dari link open.spotify.com.",
    "params": [
      {
        "name": "query",
        "label": "Kata kunci / link",
        "example": "danger line",
        "required": true
      },
      {
        "name": "limit",
        "label": "Jumlah hasil",
        "example": "10"
      }
    ]
  },
  {
    "cat": "Search",
    "method": "GET",
    "path": "/api/search/templateviral",
    "title": "Search Template Viral",
    "desc": "Cari template CapCut / preset Alight Motion publik.",
    "params": [
      {
        "name": "query",
        "label": "Kata kunci",
        "example": "jj",
        "required": true
      },
      {
        "name": "category",
        "label": "all/capcut/alight-motion",
        "example": "all"
      },
      {
        "name": "limit",
        "label": "Jumlah hasil",
        "example": "10"
      }
    ]
  },
  {
    "cat": "Search",
    "method": "GET",
    "path": "/api/search/auralys",
    "title": "Auralys",
    "desc": "Search/detail/lyric lagu: mode=search|detail|lyric.",
    "params": [
      {
        "name": "mode",
        "label": "search/detail/lyric",
        "example": "search",
        "required": true
      },
      {
        "name": "query",
        "label": "Judul + artis",
        "example": "danger line avenged sevenfold",
        "required": true
      }
    ]
  },
  {
    "cat": "Search",
    "method": "GET",
    "path": "/api/search/pinterest",
    "title": "Search Pinterest",
    "desc": "action=search cari pin, action=download ambil media dari URL pin. Sumber bisa menolak IP tertentu (503 jujur).",
    "params": [
      {
        "name": "action",
        "label": "search/download",
        "example": "search",
        "required": true
      },
      {
        "name": "query",
        "label": "Kata kunci",
        "example": "kucing"
      },
      {
        "name": "url",
        "label": "URL pin",
        "example": ""
      },
      {
        "name": "limit",
        "label": "Jumlah hasil",
        "example": "10"
      }
    ]
  },
  {
    "cat": "Tools",
    "method": "GET",
    "path": "/api/tools/amfinder",
    "title": "AM Finder",
    "desc": "Cari link preset Alight Motion dari link TikTok/YouTube.",
    "params": [
      {
        "name": "url",
        "label": "Link TikTok/YouTube",
        "example": "https://youtu.be/dQw4w9WgXcQ",
        "required": true
      }
    ]
  },
  {
    "cat": "Tools",
    "method": "GET",
    "path": "/api/tools/tempmail",
    "title": "TempMail",
    "desc": "Email sementara: action=create|inbox|mail|domains. Provider publik bisa menolak IP server (503 jujur).",
    "params": [
      {
        "name": "action",
        "label": "create/inbox/mail/domains",
        "example": "create",
        "required": true
      }
    ]
  },
  {
    "cat": "Tools",
    "method": "POST",
    "path": "/api/tools/hd",
    "title": "HD Gambar",
    "desc": "Upload gambar form-data file + multiplier 2/4, diperbesar lokal (bukan AI upscale). TRY docs belum dukung upload, pakai cURL.",
    "params": []
  },
  {
    "cat": "Tools",
    "method": "POST",
    "path": "/api/tools/removebg",
    "title": "RemoveBG",
    "desc": "Upload gambar form-data file maks 10 MB. Butuh REMOVE_BG_API_KEY milik sendiri, tanpa itu 503 jujur.",
    "params": []
  },
  {
    "cat": "Stalker",
    "method": "GET",
    "path": "/api/stalker/x",
    "title": "Stalk X",
    "desc": "Profil X publik: nama, bio, followers, avatar.",
    "params": [
      {
        "name": "username",
        "label": "Username X",
        "example": "elonmusk",
        "required": true
      }
    ]
  },
  {
    "cat": "Stalker",
    "method": "GET",
    "path": "/api/stalker/threads",
    "title": "Stalk Threads",
    "desc": "Profil Threads publik; field tak publik null + catatan.",
    "params": [
      {
        "name": "username",
        "label": "Username Threads",
        "example": "zuck",
        "required": true
      }
    ]
  },
  {
    "cat": "Stalker",
    "method": "GET",
    "path": "/api/stalker/instagram",
    "title": "Stalk Instagram",
    "desc": "Profil Instagram publik; field tak publik null + catatan, tanpa login.",
    "params": [
      {
        "name": "username",
        "label": "Username Instagram",
        "example": "instagram",
        "required": true
      }
    ]
  },
  {
    "cat": "Stalker",
    "method": "GET",
    "path": "/api/stalker/ff",
    "title": "Stalk Free Fire",
    "desc": "Nickname FF dari ID + region bila validator publik menjawab; selain itu null jujur.",
    "params": [
      {
        "name": "id",
        "label": "ID Free Fire",
        "example": "",
        "required": true
      },
      {
        "name": "region",
        "label": "Region",
        "example": "ID"
      }
    ]
  },
  {
    "cat": "Stalker",
    "method": "GET",
    "path": "/api/stalker/ml",
    "title": "Stalk Mobile Legends",
    "desc": "Nickname ML dari ID + Zone bila validator publik menjawab; selain itu null jujur.",
    "params": [
      {
        "name": "id",
        "label": "ID ML",
        "example": "",
        "required": true
      },
      {
        "name": "zone",
        "label": "Zone",
        "example": "",
        "required": true
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "POST",
    "path": "/api/canvas/lyricdev",
    "title": "Canvas LyricDev",
    "desc": "Video lirik gaya code editor (SVG animasi) + status /api/canvas/lyricdev/:id. GET query / POST form juga bisa; upload foto pakai multipart (TRY docs: isi field teks).",
    "params": [
      {
        "name": "text",
        "label": "Teks/nama/prompt",
        "example": "Revinza"
      },
      {
        "name": "name",
        "label": "Nama",
        "example": "Revinza"
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "POST",
    "path": "/api/canvas/cardisplay",
    "title": "Canvas Car Display",
    "desc": "Gambar teks di layar display mobil (SVG). GET query / POST form juga bisa; upload foto pakai multipart (TRY docs: isi field teks).",
    "params": [
      {
        "name": "text",
        "label": "Teks/nama/prompt",
        "example": "Revinza"
      },
      {
        "name": "name",
        "label": "Nama",
        "example": "Revinza"
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "POST",
    "path": "/api/canvas/fakeff",
    "title": "Canvas Fake FF",
    "desc": "Gambar lobby Free Fire palsu solo/duo/squad (SVG). GET query / POST form juga bisa; upload foto pakai multipart (TRY docs: isi field teks).",
    "params": [
      {
        "name": "text",
        "label": "Teks/nama/prompt",
        "example": "Revinza"
      },
      {
        "name": "name",
        "label": "Nama",
        "example": "Revinza"
      }
    ]
  },
  {
    "cat": "AI Image",
    "method": "POST",
    "path": "/api/canvas/nanobanana",
    "title": "NanoBanana AI Image",
    "desc": "AI image text2img/editimg. Editimg filter lokal, dilabeli jujur. GET query / POST form juga bisa; upload foto pakai multipart (TRY docs: isi field teks).",
    "params": [
      {
        "name": "text",
        "label": "Teks/nama/prompt",
        "example": "Revinza"
      },
      {
        "name": "name",
        "label": "Nama",
        "example": "Revinza"
      }
    ]
  },
  {
    "cat": "AI Image",
    "method": "POST",
    "path": "/api/canvas/imgtoimg",
    "title": "AI Img to Img",
    "desc": "Edit foto upload + prompt (filter lokal, dilabeli jujur). GET query / POST form juga bisa; upload foto pakai multipart (TRY docs: isi field teks).",
    "params": [
      {
        "name": "text",
        "label": "Teks/nama/prompt",
        "example": "Revinza"
      },
      {
        "name": "name",
        "label": "Nama",
        "example": "Revinza"
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "POST",
    "path": "/api/canvas/ktj",
    "title": "Canvas KTJ",
    "desc": "Kartu Keterangan Jomok (SVG), field kosong = acak. GET query / POST form juga bisa; upload foto pakai multipart (TRY docs: isi field teks).",
    "params": [
      {
        "name": "text",
        "label": "Teks/nama/prompt",
        "example": "Revinza"
      },
      {
        "name": "name",
        "label": "Nama",
        "example": "Revinza"
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "POST",
    "path": "/api/canvas/fakecallandro",
    "title": "Canvas Fake Call Android",
    "desc": "Fake call WhatsApp Android (SVG), upload foto profil. GET query / POST form juga bisa; upload foto pakai multipart (TRY docs: isi field teks).",
    "params": [
      {
        "name": "text",
        "label": "Teks/nama/prompt",
        "example": "Revinza"
      },
      {
        "name": "name",
        "label": "Nama",
        "example": "Revinza"
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "POST",
    "path": "/api/canvas/fakecallios",
    "title": "Canvas Fake Call iOS",
    "desc": "Fake call WhatsApp iOS (SVG), upload foto profil. GET query / POST form juga bisa; upload foto pakai multipart (TRY docs: isi field teks).",
    "params": [
      {
        "name": "text",
        "label": "Teks/nama/prompt",
        "example": "Revinza"
      },
      {
        "name": "name",
        "label": "Nama",
        "example": "Revinza"
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "POST",
    "path": "/api/canvas/igqc",
    "title": "Canvas IG Quote Chat",
    "desc": "Quote chat Instagram (SVG). GET query / POST form juga bisa; upload foto pakai multipart (TRY docs: isi field teks).",
    "params": [
      {
        "name": "text",
        "label": "Teks/nama/prompt",
        "example": "Revinza"
      },
      {
        "name": "name",
        "label": "Nama",
        "example": "Revinza"
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "POST",
    "path": "/api/canvas/postig",
    "title": "Canvas Post IG",
    "desc": "Post Instagram gaya feed (SVG), upload foto utama. GET query / POST form juga bisa; upload foto pakai multipart (TRY docs: isi field teks).",
    "params": [
      {
        "name": "text",
        "label": "Teks/nama/prompt",
        "example": "Revinza"
      },
      {
        "name": "name",
        "label": "Nama",
        "example": "Revinza"
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "POST",
    "path": "/api/canvas/ttqc",
    "title": "Canvas TT Quote Chat",
    "desc": "Quote chat TikTok (SVG). GET query / POST form juga bisa; upload foto pakai multipart (TRY docs: isi field teks).",
    "params": [
      {
        "name": "text",
        "label": "Teks/nama/prompt",
        "example": "Revinza"
      },
      {
        "name": "name",
        "label": "Nama",
        "example": "Revinza"
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "POST",
    "path": "/api/canvas/igstory",
    "title": "Canvas IG Story",
    "desc": "Story Instagram (SVG), upload foto utama. GET query / POST form juga bisa; upload foto pakai multipart (TRY docs: isi field teks).",
    "params": [
      {
        "name": "text",
        "label": "Teks/nama/prompt",
        "example": "Revinza"
      },
      {
        "name": "name",
        "label": "Nama",
        "example": "Revinza"
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "POST",
    "path": "/api/canvas/spotifycover",
    "title": "Canvas Spotify Cover",
    "desc": "Spotify Now Playing cover (SVG). GET query / POST form juga bisa; upload foto pakai multipart (TRY docs: isi field teks).",
    "params": [
      {
        "name": "text",
        "label": "Teks/nama/prompt",
        "example": "Revinza"
      },
      {
        "name": "name",
        "label": "Nama",
        "example": "Revinza"
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "POST",
    "path": "/api/canvas/profile-yt",
    "title": "Canvas Profile YT",
    "desc": "Kartu profil channel YouTube mobile/desktop dark/light (SVG). GET query / POST form juga bisa; upload foto pakai multipart (TRY docs: isi field teks).",
    "params": [
      {
        "name": "text",
        "label": "Teks/nama/prompt",
        "example": "Revinza"
      },
      {
        "name": "name",
        "label": "Nama",
        "example": "Revinza"
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "POST",
    "path": "/api/canvas/posterlagu",
    "title": "Canvas Poster Lagu",
    "desc": "Poster 1-5 lagu dari foto upload (SVG) + status :id. GET query / POST form juga bisa; upload foto pakai multipart (TRY docs: isi field teks).",
    "params": [
      {
        "name": "text",
        "label": "Teks/nama/prompt",
        "example": "Revinza"
      },
      {
        "name": "name",
        "label": "Nama",
        "example": "Revinza"
      }
    ]
  },
  {
    "cat": "Canvas",
    "method": "POST",
    "path": "/api/canvas/meme-hamburger",
    "title": "Canvas Meme Hamburger",
    "desc": "Meme hamburger (SVG animasi) + status :id. GET query / POST form juga bisa; upload foto pakai multipart (TRY docs: isi field teks).",
    "params": [
      {
        "name": "text",
        "label": "Teks/nama/prompt",
        "example": "Revinza"
      },
      {
        "name": "name",
        "label": "Nama",
        "example": "Revinza"
      }
    ]
  },
  {
    "cat": "Sistem",
    "method": "GET",
    "path": "/api/status",
    "title": "Status Server",
    "desc": "Status, uptime, total request, endpoint terlaris. Publik.",
    "params": [],
    "public": true
  },
  {
    "cat": "Sistem",
    "method": "GET",
    "path": "/api/riwayat",
    "title": "Riwayat Hit",
    "desc": "Total hit + endpoint terlaris. Publik.",
    "params": [],
    "public": true
  },
  {
    "cat": "Sistem",
    "method": "GET",
    "path": "/api/v1/health",
    "title": "Health Check",
    "desc": "Cek server hidup. Publik, tanpa API key.",
    "params": [],
    "public": true
  },
  {
    "cat": "Sistem",
    "method": "GET",
    "path": "/api/v1/",
    "title": "Info API v1",
    "desc": "Daftar endpoint v1.",
    "params": []
  },
  {
    "cat": "Sistem",
    "method": "GET",
    "path": "/api/v1/openapi.json",
    "title": "OpenAPI",
    "desc": "Spesifikasi OpenAPI 3.0, bisa diimpor ke Postman/Insomnia. Publik.",
    "params": [],
    "public": true
  }
];
