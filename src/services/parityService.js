'use strict';
// Endpoint parity Revinza API: download/search/tools/canvas/stalker
// tambahan supaya fungsi setara API sejenis, tapi semua kode, desain
// (hitam glass), dan branding milik Revinza sendiri. Sumber eksternal
// hanya API/halaman publik tanpa key orang lain; yang memang butuh
// provider berbayar membalas 503 jujur, tidak pura-pura berhasil.

const crypto = require('crypto');
const { spawn } = require('child_process');
const config = require('../config/env');
const searchService = require('./searchService');
const downloadService = require('./downloadService');
const extraService = require('./extraService');
const playService = require('./playService');
const { isPrivateHost } = require('./scraperService');

const UA_BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const UA_API = 'RevinzaAPI/2.3 (+https://revinzabotz.eu.cc)';

function gagal(status, pesan) {
  const e = new Error(pesan);
  e.statusCode = status;
  return e;
}
const bad = (pesan) => gagal(400, pesan);
const upstream = (pesan) => gagal(503, pesan);

function str(params, names, max = 500) {
  for (const name of names) {
    const v = params?.[name];
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      return String(v).trim().slice(0, max);
    }
  }
  return '';
}
function need(params, names, label, contoh, max = 500) {
  const v = str(params, names, max);
  if (!v) throw bad(`isi parameter ${label}, contoh: ${contoh}`);
  return v;
}
function clampInt(value, fallback, min, max) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
function publicUrl(input, contoh) {
  let url;
  try { url = new URL(String(input || '').trim()); } catch {
    throw bad(`URL tidak valid. Contoh: ${contoh}`);
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw bad('Hanya URL http/https yang didukung.');
  if (isPrivateHost(url.hostname)) throw bad('Alamat lokal/privat tidak bisa diakses.');
  return url;
}
function cleanUsername(input, contoh) {
  let u = String(input || '').trim();
  u = u.replace(/^https?:\/\/[^/]+\/@?/i, '').replace(/^@/, '').split(/[/?#]/)[0];
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(u)) throw bad(`isi parameter username yang valid, contoh: ${contoh}`);
  return u;
}

async function ambil(url, opsi = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opsi.timeoutMs || 20000);
  try {
    return await fetch(url, {
      ...opsi,
      signal: ctrl.signal,
      headers: { 'User-Agent': opsi.browser ? UA_BROWSER : UA_API, ...(opsi.headers || {}) },
    });
  } catch (e) {
    throw upstream(e.name === 'AbortError'
      ? 'Sumbernya lambat/tidak merespons, coba lagi sebentar.'
      : `Gagal menghubungi sumber: ${e.message}`);
  } finally { clearTimeout(timer); }
}
async function ambilJson(url, opsi = {}) {
  const res = await ambil(url, { ...opsi, headers: { Accept: 'application/json', ...(opsi.headers || {}) } });
  if (!res.ok) throw upstream(`Sumber membalas HTTP ${res.status}, coba lagi sebentar.`);
  try { return await res.json(); } catch { throw upstream('Sumber membalas data tidak valid.'); }
}
async function ambilTeks(url, opsi = {}) {
  const res = await ambil(url, {
    ...opsi, browser: true,
    headers: { Accept: 'text/html,application/xhtml+xml,*/*', ...(opsi.headers || {}) },
  });
  const buf = Buffer.from(await res.arrayBuffer());
  return { res, status: res.status, finalUrl: res.url || url, html: buf.subarray(0, 2 * 1024 * 1024).toString('utf8') };
}
const decodeEntities = (s) => String(s || '')
  .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Number.parseInt(n, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/\\u002F/g, '/').replace(/\\\//g, '/')
  .replace(/&amp;/g, '&');
const stripTags = (s) => decodeEntities(String(s || '')
  .replace(/<br\s*\/?>/gi, '\n').replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '))
  .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
function metaContent(html, prop) {
  const m = html.match(new RegExp(
    `<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']*)["']`, 'i'))
    || html.match(new RegExp(
      `<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${prop}["']`, 'i'));
  return m ? decodeEntities(m[1]).trim() : null;
}
function absolutize(base, u) {
  if (!u) return null;
  try { return new URL(decodeEntities(u), base).href; } catch { return null; }
}
function extractUrls(text) {
  const found = String(text || '').match(/https?:\/\/[^\s<>"')\]]+/gi) || [];
  return [...new Set(found.map((u) => u.replace(/[.,;]+$/, '')))];
}

/* ================= Download: ytdownload + ytmusik ================= */

async function downloadYtDownload(req, params) {
  const input = str(params, ['url', 'link', 'q', 'query'], 500);
  if (!input) throw bad('isi parameter url, contoh: ?url=https://youtu.be/dQw4w9WgXcQ&quality=360');
  const quality = str(params, ['quality', 'resolusi', 'res'], 10) || '360';
  return playService.playVideo(req, input, quality);
}

async function downloadYtMusik(req, params) {
  const input = str(params, ['url', 'link', 'q', 'query', 'judul'], 500);
  if (!input) throw bad('isi parameter url atau q, contoh: ?q=dear god avenged sevenfold');
  const lagu = await playService.playLagu(req, input);
  const ext = String(lagu.mimeType || '').includes('webm') ? 'webm'
    : String(lagu.mimeType || '').includes('mpeg') ? 'mp3' : 'm4a';
  return {
    ...lagu,
    format: ext,
    // Jujur soal format: audio sumbernya m4a/webm, tidak di-transcode
    // jadi MP3 (server panel tidak dijamin punya encoder). Field mp3
    // hanya terisi kalau sumbernya memang MP3.
    mp3: ext === 'mp3' ? lagu.audioUrl : null,
    note: ext === 'mp3'
      ? 'Audio full MP3. Link audio berlaku 2 jam, maks 15 menit / 25 MB.'
      : `Audio full format ${ext} (bukan MP3 hasil transcode; WhatsApp tetap bisa memutarnya sebagai audio). Link audio berlaku 2 jam, maks 15 menit / 25 MB.`,
  };
}

/* ================= Search: Spotify ================= */

let spotifyTokenCache = { token: null, exp: 0 };
async function spotifySearchResmi(q, type, limit) {
  if (!spotifyTokenCache.token || Date.now() > spotifyTokenCache.exp) {
    const basic = Buffer.from(`${config.spotifyClientId}:${config.spotifyClientSecret}`).toString('base64');
    const res = await ambil('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials',
    });
    if (!res.ok) throw upstream(`Spotify membalas HTTP ${res.status} saat ambil token.`);
    const j = await res.json();
    spotifyTokenCache = { token: j.access_token, exp: Date.now() + Math.max(60, (j.expires_in || 3600) - 60) * 1000 };
  }
  const types = type === 'all' ? 'track,album,artist' : type;
  const d = await ambilJson(
    `https://api.spotify.com/v1/search?q=${encodeURIComponent(q)}&type=${types}&limit=${limit}`,
    { headers: { Authorization: `Bearer ${spotifyTokenCache.token}` } });
  const mapTrack = (t) => ({
    type: 'track', title: t.name, artist: (t.artists || []).map((a) => a.name).join(', ') || null,
    album: t.album?.name || null, cover: t.album?.images?.[0]?.url || null,
    durationSeconds: t.duration_ms ? Math.round(t.duration_ms / 1000) : null,
    preview: t.preview_url || null, url: t.external_urls?.spotify || null, id: t.id,
  });
  const mapAlbum = (a) => ({
    type: 'album', title: a.name, artist: (a.artists || []).map((x) => x.name).join(', ') || null,
    cover: a.images?.[0]?.url || null, releaseDate: a.release_date || null,
    totalTracks: a.total_tracks ?? null, url: a.external_urls?.spotify || null, id: a.id,
  });
  const mapArtist = (a) => ({
    type: 'artist', title: a.name, name: a.name, cover: a.images?.[0]?.url || null,
    followers: a.followers?.total ?? null, genres: a.genres || [],
    url: a.external_urls?.spotify || null, id: a.id,
  });
  const results = [
    ...(d.tracks?.items || []).map(mapTrack),
    ...(d.albums?.items || []).map(mapAlbum),
    ...(d.artists?.items || []).map(mapArtist),
  ];
  return { query: q, type, source: 'spotify-api', total: results.length, results };
}

// Tanpa kredensial Spotify milik sendiri, search memakai katalog publik
// Deezer dan link Spotify-nya berupa halaman pencarian. Dilabeli jujur,
// tidak mengaku hasil Spotify resmi.
async function spotifySearchPublik(q, type, limit) {
  const endpoint = type === 'album' ? 'search/album' : type === 'artist' ? 'search/artist' : 'search';
  let d;
  try {
    d = await ambilJson(`https://api.deezer.com/${endpoint}?q=${encodeURIComponent(q)}&limit=${limit}`);
  } catch (e) {
    // Deezer kadang menolak dari IP tertentu; katalog publik iTunes
    // jadi cadangan supaya search tetap nyata, tetap dilabeli jujur.
    return spotifySearchItunes(q, type, limit, e.message);
  }
  const spotifySearchUrl = (text) => `https://open.spotify.com/search/${encodeURIComponent(text)}`;
  const results = (d.data || []).map((t) => {
    if (type === 'artist') {
      return {
        type: 'artist', title: t.name, name: t.name,
        cover: t.picture_xl || t.picture_big || null, fans: t.nb_fan ?? null,
        deezerUrl: t.link || null, url: spotifySearchUrl(t.name), spotifySearchUrl: spotifySearchUrl(t.name),
      };
    }
    if (type === 'album') {
      return {
        type: 'album', title: t.title, artist: t.artist?.name || null,
        cover: t.cover_xl || t.cover_big || null, totalTracks: t.nb_tracks ?? null,
        deezerUrl: t.link || null,
        url: spotifySearchUrl(`${t.title} ${t.artist?.name || ''}`.trim()),
        spotifySearchUrl: spotifySearchUrl(`${t.title} ${t.artist?.name || ''}`.trim()),
      };
    }
    return {
      type: 'track', title: t.title, artist: t.artist?.name || null,
      album: t.album?.title || null, cover: t.album?.cover_xl || t.album?.cover_big || null,
      durationSeconds: t.duration ?? null, preview: t.preview || null, deezerUrl: t.link || null,
      url: spotifySearchUrl(`${t.title} ${t.artist?.name || ''}`.trim()),
      spotifySearchUrl: spotifySearchUrl(`${t.title} ${t.artist?.name || ''}`.trim()),
    };
  });
  if (!results.length) throw gagal(404, 'Tidak ada hasil untuk kata kunci itu.');
  return {
    query: q, type, source: 'deezer-public-catalog', total: results.length, results,
    note: 'Search Spotify resmi butuh kredensial app Spotify; hasil ini dari katalog publik Deezer dan link url-nya halaman pencarian Spotify, bukan link track langsung.',
  };
}

async function spotifySearchItunes(q, type, limit, deezerError) {
  const entity = type === 'album' ? 'album' : type === 'artist' ? 'musicArtist' : 'song';
  const d = await ambilJson(
    `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=${entity}&limit=${limit}&country=ID`);
  const spotifySearchUrl = (text) => `https://open.spotify.com/search/${encodeURIComponent(text)}`;
  const results = (d.results || []).map((t) => {
    const title = t.trackName || t.collectionName || t.artistName || null;
    const artist = t.artistName || null;
    const cari = `${title || ''} ${artist || ''}`.trim();
    return {
      type, title, name: title, artist,
      album: t.collectionName || null,
      cover: t.artworkUrl100 ? t.artworkUrl100.replace('100x100', '600x600') : null,
      durationSeconds: t.trackTimeMillis ? Math.round(t.trackTimeMillis / 1000) : null,
      preview: t.previewUrl || null,
      itunesUrl: t.trackViewUrl || t.collectionViewUrl || t.artistViewUrl || null,
      url: spotifySearchUrl(cari), spotifySearchUrl: spotifySearchUrl(cari),
    };
  }).filter((r) => r.title);
  if (!results.length) throw gagal(404, 'Tidak ada hasil untuk kata kunci itu.');
  return {
    query: q, type, source: 'itunes-public-catalog', total: results.length, results,
    note: `Search Spotify resmi butuh kredensial app Spotify; Deezer menolak saat ini (${deezerError}), hasil ini dari katalog publik iTunes dan link url-nya halaman pencarian Spotify.`,
  };
}

async function searchSpotify(params) {
  const input = str(params, ['url', 'link', 'q', 'query'], 500);
  if (!input) throw bad('isi parameter q (kata kunci) atau url (link Spotify), contoh: ?q=dear god atau ?url=https://open.spotify.com/track/xxxx');
  const limit = clampInt(params.limit, 10, 1, 25);
  let type = str(params, ['type', 'tipe'], 20).toLowerCase() || 'track';
  if (!['track', 'album', 'artist', 'all'].includes(type)) type = 'track';
  if (/^https?:\/\//i.test(input)) {
    const url = publicUrl(input, 'https://open.spotify.com/track/xxxx');
    if (!/(^|\.)spotify\.com$/.test(url.hostname)) throw bad('Link bukan Spotify.');
    const info = await extraService.spotifyInfo(url.href);
    const m = url.pathname.match(/\/(track|album|artist|playlist|episode|show)\/([A-Za-z0-9]+)/);
    return {
      ...info,
      type: m ? m[1] : null,
      id: m ? m[2] : null,
      embedUrl: m ? `https://open.spotify.com/embed/${m[1]}/${m[2]}` : null,
      source: 'spotify-oembed',
    };
  }
  if (config.spotifyClientId && config.spotifyClientSecret) {
    try { return await spotifySearchResmi(input, type, limit); }
    catch (e) {
      const publik = await spotifySearchPublik(input, type, limit);
      return { ...publik, note: `Spotify API resmi gagal (${e.message}); ${publik.note}` };
    }
  }
  return spotifySearchPublik(input, type, limit);
}

/* ================= Search: TemplateViral ================= */
// Scrape halaman publik templateviral.web.id. Struktur situs bisa
// berubah / kena anti-bot; kalau tidak terbaca, error jujur 503.
const TEMPLATEVIRAL_BASE = 'https://templateviral.web.id';

function parseTemplateList(html, baseUrl) {
  const items = [];
  const seen = new Set();
  // Kartu template umumnya <a href="/template/..."><img ...> judul </a>
  // atau link detail lain di domain yang sama. Ambil semua anchor yang
  // punya gambar/judul dan bukan navigasi umum.
  for (const m of html.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = absolutize(baseUrl, m[1]);
    if (!href) continue;
    let u;
    try { u = new URL(href); } catch { continue; }
    if (!/(^|\.)templateviral\.web\.id$/.test(u.hostname)) continue;
    const path = u.pathname.replace(/\/+$/, '') || '/';
    if (['/', '/login', '/register', '/dashboard', '/pricing', '/about', '/contact', '/privacy', '/terms'].includes(path)) continue;
    if (seen.has(href)) continue;
    const inner = m[2];
    const img = inner.match(/<img[^>]+(?:src|data-src)=["']([^"']+)["']/i)?.[1]
      || inner.match(/<img[^>]+srcset=["']([^"'\s]+)/i)?.[1];
    const title = stripTags(inner.replace(/<img[^>]*>/gi, ' ')).replace(/\s+/g, ' ').trim()
      || decodeEntities(inner.match(/<img[^>]+alt=["']([^"']*)["']/i)?.[1] || '').trim();
    if (!title && !img) continue;
    if (title.length > 160) continue;
    seen.add(href);
    items.push({
      title: title || null,
      url: href,
      thumbnail: img ? absolutize(baseUrl, img) : null,
      slug: path.split('/').filter(Boolean).pop() || null,
    });
    if (items.length >= 60) break;
  }
  return items;
}

async function searchTemplateviral(params) {
  const query = str(params, ['q', 'query', 'keyword', 'search'], 200);
  const category = str(params, ['category', 'kategori', 'cat'], 80);
  const detail = str(params, ['details', 'detail', 'url', 'link', 'id', 'slug'], 500);
  const limit = clampInt(params.limit, 10, 1, 30);

  if (detail) {
    const url = /^https?:\/\//i.test(detail)
      ? publicUrl(detail, `${TEMPLATEVIRAL_BASE}/template/contoh`)
      : new URL(`/template/${encodeURIComponent(detail.replace(/^\/+/, ''))}`, TEMPLATEVIRAL_BASE);
    if (!/(^|\.)templateviral\.web\.id$/.test(url.hostname)) {
      throw bad('Link bukan templateviral.web.id.');
    }
    const { status, html, finalUrl } = await ambilTeks(url.href);
    if (status >= 400) throw upstream(`TemplateViral membalas HTTP ${status} untuk detail itu (mungkin anti-bot / template tidak ada).`);
    const ogImage = metaContent(html, 'og:image') || metaContent(html, 'twitter:image');
    const images = [...new Set([
      ogImage,
      ...[...html.matchAll(/<img[^>]+(?:src|data-src)=["']([^"']+)["']/gi)].map((m) => m[1]),
      ...[...html.replace(/\\\//g, '/').matchAll(/https:\/\/[^\s"'<>\\]+\.(?:jpe?g|png|webp)(?:\?[^\s"'<>\\]*)?/gi)].map((m) => m[0]),
    ].map((u) => absolutize(finalUrl, u)).filter(Boolean)
      .filter((u) => !/logo|icon|avatar|favicon/i.test(u)))].slice(0, 12);
    const editorLinks = [...new Set(extractUrls(html)
      .filter((u) => /templateviral\.web\.id/.test(u) && /(edit|editor|download|export|render)/i.test(u)))].slice(0, 10);
    const title = metaContent(html, 'og:title') || stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '') || null;
    if (!title && !images.length) throw upstream('Detail template tidak terbaca publik saat ini (struktur situs berubah / anti-bot).');
    return {
      mode: 'details', title, url: finalUrl,
      description: metaContent(html, 'og:description'),
      thumbnail: ogImage || images[0] || null,
      images, editorLinks,
      note: 'Detail diambil dari halaman publik TemplateViral; edit/render tetap di editor resmi situsnya.',
    };
  }

  const candidates = [];
  if (query) {
    candidates.push(`${TEMPLATEVIRAL_BASE}/?s=${encodeURIComponent(query)}`);
    candidates.push(`${TEMPLATEVIRAL_BASE}/search?q=${encodeURIComponent(query)}`);
    candidates.push(`${TEMPLATEVIRAL_BASE}/templates?search=${encodeURIComponent(query)}`);
  }
  if (category) {
    candidates.push(`${TEMPLATEVIRAL_BASE}/category/${encodeURIComponent(category.toLowerCase().replace(/\s+/g, '-'))}`);
    candidates.push(`${TEMPLATEVIRAL_BASE}/templates?category=${encodeURIComponent(category)}`);
  }
  candidates.push(`${TEMPLATEVIRAL_BASE}/`);

  let lastStatus = null;
  for (const candidate of candidates) {
    const { status, html, finalUrl } = await ambilTeks(candidate);
    lastStatus = status;
    if (status >= 400) continue;
    let items = parseTemplateList(html, finalUrl);
    if (query) {
      const q = query.toLowerCase();
      const cocok = items.filter((i) => `${i.title || ''} ${i.slug || ''}`.toLowerCase().includes(q)
        || q.split(/\s+/).some((w) => w.length > 2 && `${i.title || ''} ${i.slug || ''}`.toLowerCase().includes(w)));
      // Halaman pencarian situs bisa sudah memfilter; kalau filter lokal
      // mengosongkan tapi situs mengembalikan daftar, pakai daftar situs.
      if (cocok.length) items = cocok;
      else if (!candidate.includes('search') && !candidate.includes('?s=')) continue;
    }
    if (category) {
      const c = category.toLowerCase();
      const cocok = items.filter((i) => `${i.title || ''} ${i.url}`.toLowerCase().includes(c));
      if (cocok.length) items = cocok;
    }
    if (items.length) {
      return {
        mode: 'search', query: query || null, category: category || null,
        total: Math.min(items.length, limit), results: items.slice(0, limit),
        source: finalUrl,
        note: 'Daftar template dari halaman publik TemplateViral; buka url-nya untuk edit di editor resmi.',
      };
    }
  }
  throw upstream(`TemplateViral tidak terbaca publik saat ini${lastStatus ? ` (HTTP ${lastStatus})` : ''} — mungkin anti-bot atau struktur situs berubah. Coba lagi sebentar.`);
}

/* ================= Search: Auralys (lagu + lirik + detail) ================= */

async function searchAuralys(params) {
  const mode = (str(params, ['mode'], 20) || 'search').toLowerCase();
  if (!['search', 'detail', 'lyric'].includes(mode)) {
    throw bad('isi parameter mode: search, detail, atau lyric. Contoh: ?mode=search&q=dear god');
  }
  const input = need(params, ['q', 'query', 'url', 'link', 'id', 'judul'], 'q',
    '?mode=search&q=dear god avenged sevenfold', 500);
  const limit = clampInt(params.limit, 10, 1, 25);

  if (mode === 'lyric') {
    const lirik = await searchService.lirikSearch(input, limit);
    return { mode, query: input, total: lirik.total, results: lirik.results, source: 'lrclib' };
  }
  if (mode === 'search') {
    const [yt, lagu, lirik] = await Promise.allSettled([
      searchService.youtubeSearch(input, limit),
      searchService.laguSearch(input, Math.min(limit, 10)),
      searchService.lirikSearch(input, Math.min(limit, 5)),
    ]);
    if (yt.status === 'rejected' && lagu.status === 'rejected') throw yt.reason;
    return {
      mode, query: input,
      results: yt.status === 'fulfilled' ? yt.value.results : [],
      songs: lagu.status === 'fulfilled' ? lagu.value.results : [],
      lyrics: lirik.status === 'fulfilled' ? lirik.value.results : [],
      note: 'Hasil gabungan YouTube (video), iTunes (lagu+preview), LRCLIB (lirik).',
    };
  }
  // detail
  let video = null;
  let judulCari = input;
  if (/^https?:\/\//i.test(input) || /^[\w-]{11}$/.test(input)) {
    const url = /^https?:\/\//i.test(input) ? input : `https://www.youtube.com/watch?v=${input}`;
    const meta = await downloadService.youtubeDownload(url);
    video = meta;
    judulCari = meta.title || input;
  } else {
    const yt = await searchService.youtubeSearch(input, 5);
    video = yt.results[0] || null;
    judulCari = video?.title || input;
  }
  const [lagu, lirik, deezer] = await Promise.allSettled([
    searchService.laguSearch(judulCari, 5),
    searchService.lirikSearch(judulCari, 3),
    extraService.searchDeezer(judulCari, 5),
  ]);
  return {
    mode, query: input, video,
    song: lagu.status === 'fulfilled' ? (lagu.value.results[0] || null) : null,
    songs: lagu.status === 'fulfilled' ? lagu.value.results : [],
    lyric: lirik.status === 'fulfilled' ? (lirik.value.results[0] || null) : null,
    deezer: deezer.status === 'fulfilled' ? deezer.value.results : [],
    note: 'Detail gabungan YouTube + iTunes + LRCLIB + Deezer; bagian yang sumbernya gagal bernilai null/kosong.',
  };
}

/* ================= Search: Pinterest ================= */

function pinimgVariants(u) {
  // i.pinimg.com/<ukuran>/... -> varian lebih besar yang umumnya ada.
  const besar = u.replace(/i\.pinimg\.com\/\d+x\d*\//, 'i.pinimg.com/736x/');
  return { thumbnail: u, image: besar };
}

async function searchPinterest(params) {
  const action = (str(params, ['action', 'mode'], 20) || 'search').toLowerCase();
  if (!['search', 'download'].includes(action)) {
    throw bad('isi parameter action: search atau download. Contoh: ?action=search&q=kucing');
  }
  const type = (str(params, ['type', 'tipe'], 20) || 'all').toLowerCase();
  const limit = clampInt(params.limit, 10, 1, 30);

  if (action === 'download') {
    const input = need(params, ['url', 'link', 'q'], 'url',
      '?action=download&url=https://www.pinterest.com/pin/123456789/', 500);
    const url = publicUrl(input, 'https://www.pinterest.com/pin/123456789/');
    if (/(^|\.)pinimg\.com$/.test(url.hostname)) {
      const v = pinimgVariants(url.href);
      return { action, type: 'image', url: url.href, image: v.image, thumbnail: v.thumbnail, images: [v.image], videos: [] };
    }
    if (!/(^|\.)pinterest\.[a-z.]+$/.test(url.hostname) && !/(^|\.)pin\.it$/.test(url.hostname)) {
      throw bad('Link bukan Pinterest.');
    }
    const { status, html, finalUrl } = await ambilTeks(url.href);
    if (status >= 400) throw upstream(`Pinterest membalas HTTP ${status} (mungkin login wall / anti-bot). Pin publik saja yang bisa diambil.`);
    const image = metaContent(html, 'og:image');
    const video = metaContent(html, 'og:video') || metaContent(html, 'og:video:url')
      || decodeEntities(html.match(/https:\\?\/\\?\/v1\.pinimg\.com[^"']+\.mp4[^"']*/i)?.[0] || '') || null;
    if (!image && !video) throw upstream('Media pin tidak terbaca publik (mungkin login wall). Coba pin lain.');
    return {
      action, title: metaContent(html, 'og:title'), description: metaContent(html, 'og:description'),
      url: finalUrl, image: image || null, video: video || null,
      images: image ? [image] : [], videos: video ? [video] : [],
      note: 'Hanya media yang tampil publik di halaman pin.',
    };
  }

  const query = need(params, ['q', 'query', 'keyword'], 'q', '?action=search&q=kucing lucu', 200);
  let html = '';
  let lastStatus = null;
  for (const hostP of ['www.pinterest.com', 'id.pinterest.com']) {
    const got = await ambilTeks(`https://${hostP}/search/pins/?q=${encodeURIComponent(query)}`, {
      headers: { 'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8' },
    });
    lastStatus = got.status;
    if (got.status < 400 && /pinimg\.com/.test(got.html)) { html = got.html; break; }
    if (!html) html = got.html;
  }
  if (!/pinimg\.com/.test(html)) {
    throw upstream(`Pinterest tidak terbaca publik saat ini${lastStatus ? ` (HTTP ${lastStatus})` : ''} (login wall / anti-bot dari IP ini). Coba lagi sebentar atau action=download dengan link pin.`);
  }
  const normalized = html.replace(/\\u002f/gi, '/').replace(/\\\//g, '/');
  const rawImages = [...new Set([...normalized.matchAll(/https:\/\/i\.pinimg\.com\/[^\s"'<>\\]+/gi)]
    .map((m) => decodeEntities(m[0]).replace(/\\$/, ''))
    .filter((u) => /\.(?:jpe?g|png|webp)(?:\?|$)/i.test(u))
    .filter((u) => !/\/\d+x\d*\/.*(?:avatar|profile)/i.test(u)))];
  const rawVideos = [...new Set([...normalized.matchAll(/https:\/\/v1\.pinimg\.com[^\s"'<>\\]+\.mp4[^\s"'<>\\]*/gi)]
    .map((m) => decodeEntities(m[0])))];
  // Satu pin muncul di beberapa ukuran; kunci dedupe = nama file.
  const byFile = new Map();
  for (const u of rawImages) {
    const file = u.split('/').pop().split('?')[0];
    const prev = byFile.get(file);
    if (!prev || u.length > prev.length) byFile.set(file, u);
  }
  let results = [...byFile.values()].map((u) => {
    const v = pinimgVariants(u);
    return { type: 'image', title: null, thumbnail: v.thumbnail, image: v.image, url: v.image };
  });
  if (type === 'video') {
    results = rawVideos.map((u) => ({ type: 'video', title: null, video: u, url: u }));
  } else if (type === 'all' && rawVideos.length) {
    results = [...results, ...rawVideos.map((u) => ({ type: 'video', title: null, video: u, url: u }))];
  }
  if (!results.length) {
    // Halaman Pinterest langsung sering login wall dari IP server;
    // cadangan: pencarian gambar Bing khusus site:pinterest.com.
    const bing = await pinterestViaBing(query, limit).catch(() => null);
    if (bing && bing.results.length) return bing;
    throw upstream('Hasil Pinterest tidak terbaca publik saat ini (login wall / anti-bot dari IP ini). Coba kata kunci lain atau action=download dengan link pin.');
  }
  return {
    action, query, type, total: Math.min(results.length, limit),
    results: results.slice(0, limit),
    note: 'Gambar dari halaman pencarian publik Pinterest; judul pin tidak selalu terbaca tanpa login, jadi title bisa null.',
  };
}

async function pinterestViaBing(query, limit) {
  const url = `https://www.bing.com/images/search?q=${encodeURIComponent(`site:pinterest.com ${query}`)}&form=HDRSC2&first=1`;
  const { status, html } = await ambilTeks(url, {
    headers: { 'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8' },
  });
  if (status >= 400) return null;
  const normalized = decodeEntities(html).replace(/\\u002f/gi, '/').replace(/\\\//g, '/');
  const urls = [...new Set([...normalized.matchAll(/https:\/\/i\.pinimg\.com\/[^\s"'<>\\]+/gi)]
    .map((m) => m[0].replace(/&.*$/, ''))
    .filter((u) => /\.(?:jpe?g|png|webp)(?:\?|$)/i.test(u)))];
  const byFile = new Map();
  for (const u of urls) {
    const file = u.split('/').pop().split('?')[0];
    if (!byFile.has(file)) byFile.set(file, u);
  }
  const results = [...byFile.values()].slice(0, limit).map((u) => {
    const v = pinimgVariants(u);
    return { type: 'image', title: null, thumbnail: v.thumbnail, image: v.image, url: v.image };
  });
  if (!results.length) return null;
  return {
    action: 'search', query, type: 'image', source: 'bing-image-search-site-pinterest',
    total: results.length, results,
    note: 'Pinterest langsung login wall dari IP server, jadi hasil gambar pin diambil lewat pencarian gambar Bing site:pinterest.com. Judul pin tidak terbaca, title null.',
  };
}

/* Tools parity */
/* ================= AMFinder (preset Alight Motion) ================= */

const PRESET_HOSTS = [
  'alight.link', 'alightcreative.com', 'drive.google.com', 'docs.google.com',
  'mediafire.com', 'linktr.ee', 'bit.ly', 'dropbox.com',
];
function classifyPreset(url) {
  let host = '';
  try { host = new URL(url).hostname.toLowerCase(); } catch { return null; }
  if (host.endsWith('alight.link') || host.endsWith('alightcreative.com')) return 'alight-motion';
  if (PRESET_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return 'file-host';
  if (/\.(xml|preset|zip|rar|7z)(?:\?|$)/i.test(url)) return 'preset-file';
  return null;
}
function presetResult(platform, sourceUrl, title, text) {
  const links = extractUrls(text);
  const presets = links
    .map((url) => ({ url, type: classifyPreset(url) }))
    .filter((p) => p.type);
  return {
    platform, sourceUrl, title: title || null,
    presets, links,
    total: presets.length,
    note: presets.length
      ? 'Link preset diambil dari deskripsi/caption publik postingan.'
      : 'Tidak ada link preset di deskripsi/caption publik postingan ini (mungkin presetnya di komentar, bio, atau link di profil kreator).',
  };
}

async function toolsAmfinder(params) {
  const input = need(params, ['url', 'link', 'q'], 'url', '?url=<link TikTok atau YouTube>', 500);
  const url = publicUrl(input, 'link TikTok/YouTube');
  const host = url.hostname.toLowerCase();

  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
    const json = await ambilJson(`https://www.tikwm.com/api/?url=${encodeURIComponent(url.href)}`);
    if (!json || json.code !== 0 || !json.data) {
      throw upstream('Data TikTok tidak terbaca (link salah / video private / sumber menolak).');
    }
    const d = json.data;
    const text = [d.title, d.music_info?.title, d.author?.signature].filter(Boolean).join('\n');
    return presetResult('tiktok', url.href, d.title || null, text);
  }
  if (host === 'youtu.be' || host.endsWith('youtube.com')) {
    const id = downloadService.youtubeVideoId(url);
    if (!id) throw bad('Link bukan video YouTube yang valid.');
    const watch = `https://www.youtube.com/watch?v=${id}`;
    const { status, html } = await ambilTeks(watch, {
      headers: { 'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8' },
    });
    if (status >= 400) throw upstream(`YouTube membalas HTTP ${status}, coba lagi sebentar.`);
    let description = '';
    const m = html.match(/"shortDescription":"((?:\\.|[^"\\])*)"/);
    if (m) { try { description = JSON.parse(`"${m[1]}"`); } catch { description = ''; } }
    if (!description) description = metaContent(html, 'og:description') || '';
    const title = metaContent(html, 'og:title');
    return presetResult('youtube', watch, title, description);
  }
  throw bad('Link bukan TikTok/YouTube.');
}

/* ================= Tempmail publik ================= */
// Provider utama mail.tm (API Hydra publik), cadangan mail.gw (API
// sejenis) lalu 1secmail, karena provider bisa menolak dari IP server
// tertentu. Bentuk respons sama; token 1secmail diawali "rv1.".

const MAIL_PROVIDERS = [
  { name: 'mail.tm', base: 'https://api.mail.tm' },
  { name: 'mail.gw', base: 'https://api.mail.gw' },
];
const MAILTM_HEADERS = { Accept: 'application/ld+json' };

async function hydraToken(provider, email, password) {
  const res = await ambil(`${provider.base}/token`, {
    method: 'POST', browser: true, timeoutMs: 12000,
    headers: { 'Content-Type': 'application/json', ...MAILTM_HEADERS },
    body: JSON.stringify({ address: email, password }),
  });
  const j = await res.json().catch(() => null);
  if (!res.ok || !j?.token) throw upstream('Login tempmail gagal: email/password salah atau akun sudah kedaluwarsa.');
  return j.token;
}
async function hydraDomains(provider) {
  const d = await ambilJson(`${provider.base}/domains?page=1`,
    { browser: true, timeoutMs: 12000, headers: MAILTM_HEADERS });
  const list = Array.isArray(d) ? d : (d['hydra:member'] || []);
  return list.filter((x) => x && x.domain);
}
async function hydraCreate(provider, params) {
  const aktif = (await hydraDomains(provider))
    .filter((x) => x.isActive !== false && !x.isPrivate);
  if (!aktif.length) throw upstream('Domain tempmail lagi tidak tersedia dari sumbernya.');
  const domainPilihan = str(params, ['domain'], 100).toLowerCase();
  const domain = (domainPilihan && aktif.find((x) => x.domain === domainPilihan)?.domain)
    || aktif[0].domain;
  if (domainPilihan && domain !== domainPilihan) {
    throw bad(`domain ${domainPilihan} tidak tersedia, lihat action=domains`);
  }
  const usernameInput = str(params, ['username', 'name', 'user'], 40).toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
  const password = str(params, ['password'], 100)
    || crypto.randomBytes(12).toString('base64url');
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const username = usernameInput
      ? (attempt === 0 ? usernameInput : `${usernameInput}${crypto.randomInt(100, 999)}`)
      : `revinza${crypto.randomBytes(4).toString('hex')}`;
    const email = `${username}@${domain}`;
    const res = await ambil(`${provider.base}/accounts`, {
      method: 'POST', browser: true, timeoutMs: 12000,
      headers: { 'Content-Type': 'application/json', ...MAILTM_HEADERS },
      body: JSON.stringify({ address: email, password }),
    });
    const j = await res.json().catch(() => null);
    if (res.ok && j?.id) {
      const token = await hydraToken(provider, email, password);
      return {
        action: 'create', email, address: email, password, token, id: j.id, domain,
        source: provider.name,
        note: 'Simpan email+password+token ini. Cek masuk: action=inbox dengan token tadi. Email sementara bisa kedaluwarsa dari sumbernya, jangan buat akun penting.',
      };
    }
    lastErr = j?.['hydra:description'] || j?.message || `HTTP ${res.status}`;
    if (usernameInput && attempt === 0 && res.status !== 422) break;
  }
  throw upstream(`Gagal buat tempmail di ${provider.name}: ${lastErr || 'sumber menolak'}.`);
}
async function hydraMessages(provider, token, page) {
  const res = await ambil(`${provider.base}/messages?page=${page}`, {
    browser: true, timeoutMs: 12000,
    headers: { ...MAILTM_HEADERS, Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw upstream(`Sumber tempmail membalas HTTP ${res.status}.`);
  const d = await res.json().catch(() => null);
  const list = Array.isArray(d) ? d : (d?.['hydra:member'] || []);
  return {
    total: d?.['hydra:totalItems'] ?? list.length,
    messages: list.map((m) => ({
      id: m.id,
      from: m.from ? { name: m.from.name || null, address: m.from.address || null } : null,
      subject: m.subject || null, intro: m.intro || null,
      seen: Boolean(m.seen), hasAttachments: Boolean(m.hasAttachments),
      createdAt: m.createdAt || null,
    })),
  };
}
async function hydraMessage(provider, token, id) {
  const res = await ambil(`${provider.base}/messages/${encodeURIComponent(id)}`, {
    browser: true, timeoutMs: 12000,
    headers: { ...MAILTM_HEADERS, Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) throw gagal(404, 'Email tidak ditemukan di inbox tempmail ini.');
  if (!res.ok) throw upstream(`Sumber tempmail membalas HTTP ${res.status}.`);
  const m = await res.json().catch(() => null);
  if (!m) throw upstream('Sumber tempmail membalas data tidak valid.');
  return {
    id: m.id,
    from: m.from ? { name: m.from.name || null, address: m.from.address || null } : null,
    to: (m.to || []).map((t) => t.address || t),
    subject: m.subject || null,
    text: m.text ? String(m.text).slice(0, 20000) : null,
    html: Array.isArray(m.html) ? m.html.join('\n').slice(0, 20000)
      : (m.html ? String(m.html).slice(0, 20000) : null),
    seen: Boolean(m.seen), createdAt: m.createdAt || null,
    attachments: (m.attachments || []).map((a) => ({
      id: a.id, filename: a.filename || null,
      contentType: a.contentType || null, size: a.size ?? null,
    })),
  };
}

/* 1secmail: tanpa akun/password, token kita = login+domain terenkode. */
const SECMAIL = 'https://www.1secmail.com/api/v1/';
function secmailToken(email) {
  const [login, domain] = email.split('@');
  return `rv1.${Buffer.from(JSON.stringify({ login, domain })).toString('base64url')}`;
}
function parseSecmailToken(token) {
  try {
    const j = JSON.parse(Buffer.from(String(token).slice(4), 'base64url').toString('utf8'));
    if (/^[A-Za-z0-9._-]+$/.test(j.login || '') && /^[A-Za-z0-9.-]+$/.test(j.domain || '')) return j;
  } catch { /* token rusak */ }
  return null;
}
async function secmailCreate(params) {
  const username = str(params, ['username', 'name', 'user'], 40).toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
  const domainPilihan = str(params, ['domain'], 100).toLowerCase();
  let email = null;
  if (username && domainPilihan) {
    email = `${username}@${domainPilihan}`;
  } else {
    const list = await ambilJson(`${SECMAIL}?action=genRandomMailbox&count=1`, { browser: true, timeoutMs: 12000 });
    email = Array.isArray(list) ? list[0] : null;
    if (username && email) email = `${username}@${email.split('@')[1]}`;
    if (domainPilihan && email) email = `${email.split('@')[0]}@${domainPilihan}`;
  }
  if (!email || !/^[^@\s]+@[^@\s]+$/.test(email)) {
    throw upstream('Gagal buat tempmail di 1secmail: sumber tidak memberi alamat.');
  }
  return {
    action: 'create', email, address: email, password: null,
    token: secmailToken(email), id: null, domain: email.split('@')[1],
    source: '1secmail',
    note: 'Simpan email+token ini (provider ini tanpa password). Cek masuk: action=inbox dengan token tadi. Email sementara bisa kedaluwarsa, jangan buat akun penting.',
  };
}
async function secmailInbox(akun) {
  const list = await ambilJson(
    `${SECMAIL}?action=getMessages&login=${encodeURIComponent(akun.login)}&domain=${encodeURIComponent(akun.domain)}`,
    { browser: true, timeoutMs: 12000 });
  const messages = (Array.isArray(list) ? list : []).map((m) => ({
    id: m.id,
    from: m.from ? { name: null, address: m.from } : null,
    subject: m.subject || null, intro: null, seen: false,
    hasAttachments: false, createdAt: m.date || null,
  }));
  return { total: messages.length, messages };
}
async function secmailMail(akun, id) {
  const m = await ambilJson(
    `${SECMAIL}?action=readMessage&login=${encodeURIComponent(akun.login)}&domain=${encodeURIComponent(akun.domain)}&id=${encodeURIComponent(id)}`,
    { browser: true, timeoutMs: 12000 });
  if (!m || !m.id) throw gagal(404, 'Email tidak ditemukan di inbox tempmail ini.');
  return {
    id: m.id,
    from: m.from ? { name: null, address: m.from } : null,
    to: [`${akun.login}@${akun.domain}`],
    subject: m.subject || null,
    text: m.textBody ? String(m.textBody).slice(0, 20000) : null,
    html: m.htmlBody ? String(m.htmlBody).slice(0, 20000) : null,
    seen: true, createdAt: m.date || null,
    attachments: (m.attachments || []).map((a) => ({
      id: null, filename: a.filename || null,
      contentType: a.contentType || null, size: a.size ?? null,
    })),
  };
}

async function toolsTempmail(params) {
  const actionRaw = (str(params, ['action', 'mode'], 20) || 'create').toLowerCase();
  const action = { list: 'inbox', read: 'mail', domain: 'domains' }[actionRaw] || actionRaw;
  if (!['create', 'inbox', 'mail', 'domains'].includes(action)) {
    throw bad('isi parameter action: create, inbox, mail, atau domains. Contoh: ?action=create');
  }

  if (action === 'domains') {
    const errors = [];
    for (const provider of MAIL_PROVIDERS) {
      try {
        const domains = (await hydraDomains(provider)).map((x) => ({
          domain: x.domain, active: x.isActive !== false,
          private: Boolean(x.isPrivate), source: provider.name,
        }));
        if (domains.length) return { action, domains, total: domains.length, source: provider.name };
      } catch (e) { errors.push(`${provider.name}: ${e.message}`); }
    }
    try {
      const list = await ambilJson(`${SECMAIL}?action=getDomainList`, { browser: true, timeoutMs: 12000 });
      const domains = (Array.isArray(list) ? list : [])
        .map((domain) => ({ domain, active: true, private: false, source: '1secmail' }));
      if (domains.length) return { action, domains, total: domains.length, source: '1secmail' };
    } catch (e) { errors.push(`1secmail: ${e.message}`); }
    throw upstream(`Semua provider tempmail menolak saat ini (${errors.join('; ')}). Coba lagi sebentar.`);
  }

  if (action === 'create') {
    const errors = [];
    for (const provider of MAIL_PROVIDERS) {
      try { return await hydraCreate(provider, params); }
      catch (e) {
        if (e.statusCode === 400) throw e;
        errors.push(`${provider.name}: ${e.message}`);
      }
    }
    try { return await secmailCreate(params); }
    catch (e) { errors.push(`1secmail: ${e.message}`); }
    throw upstream(`Semua provider tempmail menolak saat ini (${errors.join('; ')}). Coba lagi sebentar.`);
  }

  // inbox / mail
  let token = str(params, ['token'], 2000);
  const email = str(params, ['email', 'address'], 200);
  const password = str(params, ['password'], 200);
  if (!token && email && !password && /^[^@\s]+@[^@\s]+$/.test(email)) {
    // Alamat 1secmail tanpa password bisa langsung jadi token.
    token = secmailToken(email.toLowerCase());
  }
  if (!token && !(email && password)) {
    throw bad('isi parameter token (dari action=create) atau email+password tempmail kamu');
  }
  const page = clampInt(params.page, 1, 1, 20);
  const id = action === 'mail'
    ? need(params, ['id', 'mailId', 'messageId'], 'id', '?action=mail&id=xxxx', 100) : null;

  if (token && token.startsWith('rv1.')) {
    const akun = parseSecmailToken(token);
    if (!akun) throw bad('token tempmail tidak valid, buat baru dengan action=create');
    if (action === 'inbox') {
      const { total, messages } = await secmailInbox(akun);
      return { action, page, total, messages, source: '1secmail' };
    }
    return { action, ...(await secmailMail(akun, id)), source: '1secmail' };
  }

  const errors = [];
  for (const provider of MAIL_PROVIDERS) {
    try {
      const bearer = token || await hydraToken(provider, email, password);
      if (action === 'inbox') {
        const { total, messages } = await hydraMessages(provider, bearer, page);
        return { action, page, total, messages, source: provider.name };
      }
      return { action, ...(await hydraMessage(provider, bearer, id)), source: provider.name };
    } catch (e) {
      if (e.statusCode === 404) throw e;
      errors.push(`${provider.name}: ${e.message}`);
    }
  }
  throw upstream(`Token tempmail tidak valid/kedaluwarsa atau provider menolak (${errors.join('; ')}). Buat baru dengan action=create.`);
}

/* ================= Upload gambar: validasi + HD + RemoveBG ================= */

const IMAGE_TYPES = [
  { mime: 'image/png', ext: 'png', test: (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  { mime: 'image/jpeg', ext: 'jpg', test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/webp', ext: 'webp', test: (b) => b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' },
  { mime: 'image/gif', ext: 'gif', test: (b) => b.length > 6 && ['GIF87a', 'GIF89a'].includes(b.toString('ascii', 0, 6)) },
];
function detectImage(buffer) {
  if (!buffer || !buffer.length) return null;
  return IMAGE_TYPES.find((t) => t.test(buffer)) || null;
}
function needImageFile(file, maxBytes, label = 'file') {
  if (!file || !file.buffer || !file.buffer.length) {
    throw bad(`isi file gambar lewat upload multipart field "${label}" (POST form-data)`);
  }
  if (file.buffer.length > maxBytes) {
    throw gagal(413, `File kegedean, maks ${Math.round(maxBytes / 1024 / 1024)} MB.`);
  }
  const type = detectImage(file.buffer);
  if (!type) throw bad('File bukan gambar PNG/JPG/WebP/GIF yang valid.');
  return type;
}

function runFfmpeg(args, input, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    let proc;
    try {
      proc = spawn(config.ffmpegPath || 'ffmpeg', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    } catch {
      return reject(upstream('HD belum aktif: ffmpeg tidak tersedia di server ini.'));
    }
    const out = [];
    let outBytes = 0;
    let errText = '';
    const timer = setTimeout(() => { proc.kill('SIGKILL'); }, timeoutMs);
    proc.on('error', (e) => {
      clearTimeout(timer);
      reject(upstream(e.code === 'ENOENT'
        ? 'HD belum aktif: ffmpeg tidak tersedia di server ini, dan AI upscale publik tanpa key belum ada yang stabil.'
        : `HD gagal jalan di server: ${e.message}`));
    });
    proc.stdout.on('data', (chunk) => {
      outBytes += chunk.length;
      if (outBytes > 25 * 1024 * 1024) { proc.kill('SIGKILL'); return; }
      out.push(chunk);
    });
    proc.stderr.on('data', (chunk) => { errText = (errText + chunk.toString()).slice(-4000); });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (outBytes > 25 * 1024 * 1024) return reject(gagal(413, 'Hasil HD kegedean (maks 25 MB), coba multiplier lebih kecil.'));
      if (code !== 0 || !out.length) {
        const last = errText.split('\n').filter(Boolean).pop();
        return reject(upstream(`HD gagal memproses gambar ini${last ? `: ${last}` : ''}.`));
      }
      return resolve(Buffer.concat(out));
    });
    proc.stdin.on('error', () => {});
    proc.stdin.end(input);
  });
}

async function probeImageSize(buffer) {
  return new Promise((resolve) => {
    let proc;
    try { proc = spawn(config.ffmpegPath || 'ffmpeg', ['-hide_banner', '-i', 'pipe:0'], { stdio: ['pipe', 'ignore', 'pipe'] }); }
    catch { return resolve(null); }
    let errText = '';
    const timer = setTimeout(() => proc.kill('SIGKILL'), 15000);
    proc.on('error', () => { clearTimeout(timer); resolve(null); });
    proc.stderr.on('data', (c) => { errText += c.toString(); });
    proc.on('close', () => {
      clearTimeout(timer);
      const line = errText.split('\n').find((l) => /Video:/.test(l)) || '';
      const m = line.match(/\b(\d{2,5})x(\d{2,5})\b/);
      resolve(m ? { width: Number(m[1]), height: Number(m[2]) } : null);
    });
    proc.stdin.on('error', () => {});
    proc.stdin.end(buffer);
  });
}

// HD lokal: upscale lanczos + sharpen pakai ffmpeg server. Ini BUKAN AI
// upscale dan dilabeli begitu; kalau ffmpeg tidak ada di server, 503.
async function toolsHd(params, file) {
  const multiplier = Number.parseInt(str(params, ['multiplier', 'scale', 'x'], 5) || '2', 10);
  if (![2, 4].includes(multiplier)) throw bad('isi parameter multiplier: 2 atau 4');
  const type = needImageFile(file, 10 * 1024 * 1024);
  const size = await probeImageSize(file.buffer);
  if (size && (size.width * multiplier > 8000 || size.height * multiplier > 8000
    || size.width * size.height * multiplier * multiplier > 40_000_000)) {
    throw gagal(413, `Gambar ${size.width}x${size.height} x${multiplier} kegedean (maks hasil 8000px / 40 MP). Coba multiplier lebih kecil.`);
  }
  const sharpen = !size || (size.width * multiplier >= 16 && size.height * multiplier >= 16)
    ? ',unsharp=5:5:0.8:5:5:0.0' : '';
  const out = await runFfmpeg([
    '-hide_banner', '-loglevel', 'error', '-i', 'pipe:0',
    '-vf', `scale=iw*${multiplier}:ih*${multiplier}:flags=lanczos${sharpen}`,
    '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', 'pipe:1',
  ], file.buffer);
  return {
    format: 'png', mimeType: 'image/png', multiplier,
    width: size ? size.width * multiplier : null,
    height: size ? size.height * multiplier : null,
    originalWidth: size?.width ?? null, originalHeight: size?.height ?? null,
    sizeBytes: out.length,
    image: `data:image/png;base64,${out.toString('base64')}`,
    method: 'ffmpeg-lanczos-sharpen',
    note: 'Hasil upscale lokal lanczos + sharpen (bukan AI upscale), jadi detail baru tidak diciptakan AI.',
    inputFormat: type.ext,
  };
}

// RemoveBG asli butuh provider; tanpa key+URL provider milik sendiri di
// .env, balas 503 jujur. Tidak ada proses lokal yang jujur untuk foto
// umum, jadi tidak pura-pura menghasilkan gambar transparan.
async function toolsRemovebg(params, file) {
  needImageFile(file, 10 * 1024 * 1024);
  if (!config.removeBgApiKey || !config.removeBgApiUrl) {
    throw upstream('RemoveBG belum aktif: provider hapus background butuh API key milik sendiri (REMOVE_BG_API_KEY + REMOVE_BG_API_URL di .env server). Belum ada layanan publik tanpa key yang stabil, jadi endpoint ini tidak pura-pura menghasilkan gambar.');
  }
  const form = new FormData();
  const type = detectImage(file.buffer);
  form.append('image_file', new Blob([file.buffer], { type: type.mime }), `upload.${type.ext}`);
  form.append('size', 'auto');
  const res = await ambil(config.removeBgApiUrl, {
    method: 'POST', timeoutMs: 60000,
    headers: { 'X-Api-Key': config.removeBgApiKey },
    body: form,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw upstream(`Provider RemoveBG membalas HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}.`);
  }
  const out = Buffer.from(await res.arrayBuffer());
  if (!detectImage(out)) throw upstream('Provider RemoveBG membalas bukan gambar.');
  return {
    format: 'png', mimeType: 'image/png', sizeBytes: out.length,
    image: `data:image/png;base64,${out.toString('base64')}`,
    method: 'provider-removebg',
    note: 'Background dihapus provider yang dikonfigurasi server sendiri.',
  };
}

/* ================= Canvas hitam glass (SVG lokal Revinza) ================= */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function wrapText(text, maxChars, maxLines = 6) {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > maxChars && line) { lines.push(line); line = w; }
    else line = (line + ' ' + w).trim();
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, Math.max(1, maxChars - 1))}…`;
  }
  return lines;
}
const ACCENTS = {
  ungu: '#8b5cf6', violet: '#8b5cf6', biru: '#38bdf8', cyan: '#22d3ee',
  hijau: '#34d399', merah: '#fb7185', pink: '#f472b6', oranye: '#fb923c',
  kuning: '#facc15', emas: '#eab308', putih: '#e5e7eb',
};
function accentOf(params, fallback = '#8b5cf6') {
  const raw = str(params, ['color', 'warna', 'theme', 'tema', 'accent'], 30).toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(raw)) return raw;
  return ACCENTS[raw] || fallback;
}
function textLines(x, y, lines, { size = 48, fill = '#ffffff', weight = 'bold', lh = 1.25, anchor = 'start', opacity = 1 } = {}) {
  return lines.map((l, i) => `<text x="${x}" y="${Math.round(y + i * size * lh)}" text-anchor="${anchor}" font-family="Arial,Helvetica,sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}" opacity="${opacity}">${esc(l)}</text>`).join('');
}
function panel(x, y, w, h, r = 36) {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="#ffffff" opacity="0.06"/>`
    + `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="none" stroke="#ffffff" stroke-opacity="0.16" stroke-width="2"/>`;
}
function pill(x, y, text, accent) {
  const w = Math.max(150, text.length * 21 + 56);
  return `<rect x="${x}" y="${y}" width="${w}" height="54" rx="27" fill="${accent}" opacity="0.92"/>`
    + `<text x="${x + w / 2}" y="${y + 37}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="27" font-weight="bold" fill="#0a0a0c">${esc(text)}</text>`;
}
function svgDoc(w, h, accent, inner) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
    + `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">`
    + `<stop offset="0" stop-color="#050506"/><stop offset="0.55" stop-color="#0c0c10"/><stop offset="1" stop-color="#14141b"/></linearGradient>`
    + `<radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">`
    + `<stop offset="0" stop-color="${accent}" stop-opacity="0.5"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient></defs>`
    + `<rect width="${w}" height="${h}" fill="url(#bg)"/>`
    + `<circle cx="${Math.round(w * 0.88)}" cy="${Math.round(h * 0.08)}" r="${Math.round(Math.max(w, h) * 0.42)}" fill="url(#glow)"/>`
    + `<circle cx="${Math.round(w * 0.05)}" cy="${Math.round(h * 0.96)}" r="${Math.round(Math.max(w, h) * 0.34)}" fill="url(#glow)" opacity="0.55"/>`
    + inner
    + `<text x="${w - 48}" y="${h - 40}" text-anchor="end" font-family="Arial,Helvetica,sans-serif" font-size="30" font-weight="bold" fill="#ffffff" opacity="0.55">Revinza API</text>`
    + `</svg>`;
}
function canvasOut(svg, w, h, extra = {}) {
  return {
    format: 'svg', width: w, height: h,
    image: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
    note: 'Gambar SVG hitam glass dibuat lokal. Tambahkan format=svg untuk respons gambar langsung.',
    ...extra,
  };
}
function initialOf(name) {
  return (String(name || 'R').trim().charAt(0) || 'R').toUpperCase();
}
function avatarSvg(cx, cy, r, image, name, accent, id = 'av') {
  if (image) {
    return `<defs><clipPath id="${id}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath></defs>`
      + `<image href="${esc(image)}" x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})"/>`
      + `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${accent}" stroke-width="5"/>`;
  }
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${accent}" opacity="0.9"/>`
    + `<text x="${cx}" y="${cy + r * 0.36}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="${Math.round(r * 1.05)}" font-weight="bold" fill="#0a0a0c">${esc(initialOf(name))}</text>`;
}
function imageCover(x, y, w, h, image, accent, id = 'cov', label = 'Revinza') {
  if (image) {
    return `<defs><clipPath id="${id}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="32"/></clipPath></defs>`
      + `<image href="${esc(image)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})"/>`
      + `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="32" fill="none" stroke="#ffffff" stroke-opacity="0.18" stroke-width="2"/>`;
  }
  return `<defs><linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1">`
    + `<stop offset="0" stop-color="${accent}"/><stop offset="1" stop-color="#111116"/></linearGradient></defs>`
    + `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="32" fill="url(#${id}g)" opacity="0.92"/>`
    + `<circle cx="${x + w / 2}" cy="${y + h / 2 - 30}" r="${Math.round(Math.min(w, h) * 0.16)}" fill="#ffffff" opacity="0.18"/>`
    + `<text x="${x + w / 2}" y="${y + h / 2 + Math.round(Math.min(w, h) * 0.16)}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="44" font-weight="bold" fill="#ffffff">${esc(label)}</text>`;
}

// Ambil foto dari upload multipart (field apa pun yang cocok), URL
// publik, atau data URI. Embed sebagai data URI, maks 3 MB.
const CANVAS_IMAGE_MAX = 3 * 1024 * 1024;
async function resolveCanvasImage(params, files, fieldNames, urlNames) {
  const file = fieldNames.map((n) => files?.[n]).find((f) => f && f.buffer?.length)
    || null;
  if (file) {
    const type = needImageFile(file, CANVAS_IMAGE_MAX, fieldNames[0]);
    return `data:${type.mime};base64,${file.buffer.toString('base64')}`;
  }
  const raw = str(params, urlNames, 4_500_000);
  if (!raw) return null;
  if (/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(raw)) {
    if (raw.length > 4_200_000) throw gagal(413, 'Gambar data URI kegedean, maks sekitar 3 MB.');
    return raw;
  }
  if (/^https?:\/\//i.test(raw)) {
    const url = publicUrl(raw, 'https://example.com/foto.jpg');
    const res = await ambil(url.href, { timeoutMs: 15000, browser: true });
    if (!res.ok) throw upstream(`Foto dari URL membalas HTTP ${res.status}.`);
    const len = Number(res.headers.get('content-length') || 0);
    if (len > CANVAS_IMAGE_MAX) throw gagal(413, 'Foto dari URL kegedean, maks 3 MB.');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > CANVAS_IMAGE_MAX) throw gagal(413, 'Foto dari URL kegedean, maks 3 MB.');
    const type = detectImage(buf);
    if (!type) throw bad('URL foto bukan gambar PNG/JPG/WebP/GIF yang valid.');
    return `data:${type.mime};base64,${buf.toString('base64')}`;
  }
  throw bad('parameter foto harus URL gambar publik atau data URI gambar');
}
const mainImage = (params, files) => resolveCanvasImage(params, files,
  ['image', 'file', 'photo', 'foto', 'cover', 'background', 'bg', 'banner', 'gambar'],
  ['imageUrl', 'image', 'photo', 'foto', 'cover', 'background', 'banner', 'url']);
const avatarImage = (params, files) => resolveCanvasImage(params, files,
  ['avatar', 'profile', 'pp', 'icon'],
  ['avatarUrl', 'avatar', 'profile', 'pp']);

/* Job canvas in-memory (lyricdev, posterlagu, meme-hamburger).
   Hasilnya SVG (animasi SMIL untuk lyricdev/meme), bukan MP4. */
const canvasJobs = new Map();
function saveJob(kind, result) {
  const id = crypto.randomBytes(8).toString('hex');
  const job = {
    id, jobId: id, kind, status: 'done', format: 'svg',
    statusUrl: `/canvas/${kind}/${id}`,
    createdAt: new Date().toISOString(),
    result,
  };
  canvasJobs.set(`${kind}:${id}`, job);
  while (canvasJobs.size > 100) canvasJobs.delete(canvasJobs.keys().next().value);
  return { ...result, id, jobId: id, status: 'done', statusUrl: job.statusUrl };
}
function canvasJobStatus(kind, id) {
  const job = canvasJobs.get(`${kind}:${String(id || '')}`);
  if (!job) throw gagal(404, 'Job canvas tidak ditemukan/kedaluwarsa (job disimpan di memori server, maks 100 job terakhir). Buat lagi dari endpoint utamanya.');
  return {
    id: job.id, jobId: job.id, kind: job.kind, status: job.status,
    format: job.format, createdAt: job.createdAt, ...job.result,
    note: 'Hasil job format SVG (animasi SVG bila ada), bukan MP4.',
  };
}

async function canvasParity(kind, params, files) {
  const accent = accentOf(params);
  const name = str(params, ['name', 'nama', 'username', 'nickname', 'channel'], 80);
  const username = str(params, ['username', 'user', 'handle'], 60).replace(/^@/, '');
  const title = str(params, ['title', 'judul', 'song', 'lagu'], 120);
  const artist = str(params, ['artist', 'artis', 'author', 'penyanyi'], 80);
  const text = str(params, ['text', 'quote', 'caption', 'message', 'pesan'], 600);

  switch (kind) {
    case 'lyricdev': {
      const lyrics = need(params, ['lyrics', 'lirik', 'text', 'quote'], 'lirik',
        '?judul=Dear God&artis=Avenged Sevenfold&lirik=baris lirik kamu', 1200);
      const cover = await mainImage(params, files);
      const lines = wrapText(lyrics, 26, 7);
      const lineSvg = lines.map((l, i) => {
        const y = 760 + i * 92;
        const begin = (i * 1.4).toFixed(1);
        return `<text x="540" y="${y}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="58" font-weight="bold" fill="#ffffff" opacity="0.3">`
          + `<animate attributeName="opacity" values="0.3;1;0.3" keyTimes="0;0.25;1" dur="${(lines.length * 1.4).toFixed(1)}s" begin="${begin}s" repeatCount="indefinite"/>${esc(l)}</text>`;
      }).join('');
      const inner = imageCover(290, 150, 500, 500, cover, accent, 'cov', title || 'Lyric')
        + textLines(540, 700 - 40, wrapText(title || 'Lyric Video', 30, 1), { size: 52, anchor: 'middle' })
        + (artist ? textLines(540, 700 + 22, [artist], { size: 38, fill: '#c9c9d4', weight: 'normal', anchor: 'middle' }) : '')
        + lineSvg
        + `<rect x="140" y="1760" width="800" height="12" rx="6" fill="#ffffff" opacity="0.15"/>`
        + `<rect x="140" y="1760" width="0" height="12" rx="6" fill="${accent}"><animate attributeName="width" from="0" to="800" dur="${(lines.length * 1.4).toFixed(1)}s" repeatCount="indefinite"/></rect>`;
      const out = canvasOut(svgDoc(1080, 1920, accent, inner), 1080, 1920, {
        title: title || null, artist: artist || null, animated: true,
      });
      out.note = 'Lyricdev format SVG animasi (bukan MP4). Tambahkan format=svg untuk gambar langsung.';
      return saveJob(kind, out);
    }

    case 'cardisplay': {
      const car = need(params, ['car', 'mobil', 'model', 'title', 'name', 'nama'], 'car',
        '?car=Toyota Supra&price=Rp1,2 M', 100);
      const price = str(params, ['price', 'harga'], 60);
      const spec = str(params, ['spec', 'spek', 'description', 'desc', 'text'], 300);
      const photo = await mainImage(params, files);
      const inner = panel(70, 70, 1460, 860)
        + imageCover(120, 120, 1360, 520, photo, accent, 'cov', car)
        + textLines(120, 740, wrapText(car, 34, 1), { size: 72 })
        + (spec ? textLines(120, 812, wrapText(spec, 58, 2), { size: 38, fill: '#c9c9d4', weight: 'normal' }) : '')
        + (price ? pill(120, 852, price, accent) : '');
      return canvasOut(svgDoc(1600, 1000, accent, inner), 1600, 1000, { car, price: price || null });
    }

    case 'fakeff': {
      const nick = need(params, ['username', 'nickname', 'name', 'nama'], 'username',
        '?username=Revinza&level=65&uid=123456789', 60);
      const level = str(params, ['level', 'lvl'], 10) || '1';
      const uid = str(params, ['uid', 'id'], 30);
      const guild = str(params, ['guild', 'clan'], 60);
      const rank = str(params, ['rank'], 40);
      const avatar = (await avatarImage(params, files)) || (await mainImage(params, files));
      const inner = panel(80, 180, 920, 720)
        + avatarSvg(300, 460, 150, avatar, nick, '#fb923c')
        + pill(120, 660, `Lv. ${level}`, '#fb923c')
        + textLines(510, 400, wrapText(nick, 18, 2), { size: 68 })
        + textLines(510, 540, [
          uid ? `UID: ${uid}` : 'UID: -',
          guild ? `Guild: ${guild}` : null,
          rank ? `Rank: ${rank}` : null,
        ].filter(Boolean), { size: 42, fill: '#c9c9d4', weight: 'normal', lh: 1.5 })
        + textLines(540, 1010, ['Kartu profil generik buatan Revinza API'], { size: 32, fill: '#9a9aa8', weight: 'normal', anchor: 'middle' });
      return canvasOut(svgDoc(1080, 1080, '#fb923c', inner), 1080, 1080, {
        username: nick, level, uid: uid || null,
        note: 'Kartu profil generik (bukan screenshot game). format=svg untuk gambar langsung.',
      });
    }

    case 'nanobanana': {
      const mode = (str(params, ['mode', 'type'], 20) || 'text2img').toLowerCase();
      const prompt = str(params, ['prompt', 'text', 'q'], 500);
      if (mode === 'editimg' || mode === 'edit') {
        const photo = await mainImage(params, files);
        if (!photo) throw bad('isi foto untuk mode editimg lewat upload multipart field "image" atau parameter imageUrl');
        return canvasEditImage(photo, prompt, accent, 'nanobanana-editimg');
      }
      if (!prompt) throw bad('isi parameter prompt, contoh: ?prompt=kucing astronaut gaya anime');
      const width = clampInt(params.width, 1024, 256, 1536);
      const height = clampInt(params.height, 1024, 256, 1536);
      const seed = Number.parseInt(params.seed, 10);
      const qs = new URLSearchParams({ width, height, nologo: 'true' });
      if (Number.isFinite(seed)) qs.set('seed', seed);
      // Key AI server tidak pernah ditempel ke URL yang dikembalikan.
      return {
        format: 'jpg', width, height, prompt, mode: 'text2img',
        image: `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?${qs}`,
        note: 'Gambar AI dibuat saat URL dibuka; bisa butuh beberapa detik.',
      };
    }

    case 'imgtoimg': {
      const prompt = str(params, ['prompt', 'text', 'style', 'gaya'], 500);
      const photo = await mainImage(params, files);
      if (!photo) throw bad('isi foto lewat upload multipart field "image" atau parameter imageUrl');
      return canvasEditImage(photo, prompt, accent, 'imgtoimg');
    }

    case 'ktj': {
      const nama = need(params, ['name', 'nama'], 'nama', '?nama=Revinza&status=Jomblo bahagia', 60);
      const ttl = str(params, ['ttl', 'birth', 'lahir'], 60);
      const alamat = str(params, ['alamat', 'address', 'kota'], 80);
      const status = str(params, ['status'], 60) || 'Jomblo';
      const sejak = str(params, ['sejak', 'since', 'tahun'], 30);
      const photo = (await avatarImage(params, files)) || (await mainImage(params, files));
      const rows = [
        ['Nama', nama], ['TTL', ttl || '-'], ['Alamat', alamat || '-'],
        ['Status', status], ['Sejak', sejak || '-'],
      ];
      const rowSvg = rows.map(([k, v], i) => {
        const y = 430 + i * 92;
        return `<text x="120" y="${y}" font-family="Arial,Helvetica,sans-serif" font-size="40" fill="#9a9aa8">${esc(k)}</text>`
          + `<text x="380" y="${y}" font-family="Arial,Helvetica,sans-serif" font-size="44" font-weight="bold" fill="#ffffff">: ${esc(v)}</text>`;
      }).join('');
      const inner = panel(60, 60, 1480, 880)
        + textLines(800, 190, ['KARTU TANDA JOMBLO'], { size: 76, anchor: 'middle', fill: accent })
        + textLines(800, 258, ['Republik Hati — kartu parodi, bukan dokumen resmi'], { size: 36, fill: '#c9c9d4', weight: 'normal', anchor: 'middle' })
        + `<rect x="120" y="320" width="1360" height="4" fill="${accent}" opacity="0.7"/>`
        + rowSvg
        + imageCover(1130, 380, 340, 430, photo, accent, 'cov', nama);
      return canvasOut(svgDoc(1600, 1000, accent, inner), 1600, 1000, {
        name: nama, status,
        note: 'Kartu parodi buatan Revinza API, bukan dokumen resmi. format=svg untuk gambar langsung.',
      });
    }

    case 'fakecallandro':
    case 'fakecallios': {
      const caller = need(params, ['name', 'nama', 'username'], 'name',
        `?name=Fadila&duration=00:12`, 60);
      const duration = str(params, ['duration', 'durasi', 'time'], 20) || '00:00';
      const number = str(params, ['number', 'nomor', 'phone'], 30);
      const ios = kind === 'fakecallios';
      const avatar = (await avatarImage(params, files)) || (await mainImage(params, files));
      const btn = (cx, color, label) => `<circle cx="${cx}" cy="1560" r="92" fill="${color}"/>`
        + `<text x="${cx}" y="1578" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="38" font-weight="bold" fill="#ffffff">${esc(label)}</text>`;
      const inner = panel(70, 90, 940, 1740, 64)
        + textLines(540, 300, [ios ? 'iPhone' : 'Panggilan masuk'], { size: 40, fill: '#c9c9d4', weight: 'normal', anchor: 'middle' })
        + avatarSvg(540, 620, 190, avatar, caller, accent)
        + textLines(540, 930, wrapText(caller, 24, 2), { size: 76, anchor: 'middle' })
        + textLines(540, 1030, [number || duration], { size: 44, fill: '#c9c9d4', weight: 'normal', anchor: 'middle' })
        + (number ? textLines(540, 1100, [duration], { size: 40, fill: '#9a9aa8', weight: 'normal', anchor: 'middle' }) : '')
        + btn(300, '#ef4444', 'Tolak') + btn(780, '#22c55e', 'Terima')
        + textLines(540, 1760, ['Layar generik buatan Revinza API'], { size: 30, fill: '#9a9aa8', weight: 'normal', anchor: 'middle' });
      return canvasOut(svgDoc(1080, 1920, accent, inner), 1080, 1920, {
        name: caller, platform: ios ? 'ios' : 'android', duration,
        note: 'Layar panggilan generik (bukan screenshot HP asli). format=svg untuk gambar langsung.',
      });
    }

    case 'igqc': {
      const quote = need(params, ['text', 'quote', 'message', 'pesan'], 'text',
        '?username=revinza&text=halo dunia', 600);
      const user = username || name || 'revinza';
      const avatar = (await avatarImage(params, files)) || (await mainImage(params, files));
      const lines = wrapText(quote, 30, 6);
      const inner = panel(70, 240, 940, 600)
        + avatarSvg(210, 410, 86, avatar, user, '#f472b6')
        + textLines(340, 395, [`@${user}`], { size: 52 })
        + textLines(340, 462, ['Instagram'], { size: 36, fill: '#9a9aa8', weight: 'normal' })
        + textLines(140, 620, lines, { size: 54, lh: 1.35 });
      return canvasOut(svgDoc(1080, 1080, '#f472b6', inner), 1080, 1080, { username: user, text: quote });
    }

    case 'postig': {
      const user = username || name || 'revinza';
      const caption = str(params, ['caption', 'text'], 500);
      const likes = str(params, ['likes', 'like'], 30);
      const photo = await mainImage(params, files);
      const avatar = await avatarImage(params, files);
      const inner = panel(60, 60, 960, 960)
        + avatarSvg(160, 170, 58, avatar, user, '#f472b6')
        + textLines(250, 190, [`@${user}`], { size: 50 })
        + imageCover(110, 270, 860, 520, photo, '#f472b6', 'cov', user)
        + textLines(110, 880, [
          likes ? `${likes} suka` : null,
          caption ? `@${user} ${caption}`.slice(0, 90) : null,
        ].filter(Boolean), { size: 40, weight: 'normal', lh: 1.4 });
      return canvasOut(svgDoc(1080, 1080, '#f472b6', inner), 1080, 1080, {
        username: user, caption: caption || null,
        note: 'Kartu postingan generik buatan Revinza API. format=svg untuk gambar langsung.',
      });
    }

    case 'ttqc': {
      const quote = need(params, ['text', 'quote', 'comment', 'komentar', 'message'], 'text',
        '?username=revinza&text=komentar kamu', 600);
      const user = username || name || 'revinza';
      const likes = str(params, ['likes', 'like'], 30);
      const avatar = (await avatarImage(params, files)) || (await mainImage(params, files));
      const inner = panel(70, 240, 940, 600)
        + avatarSvg(210, 410, 86, avatar, user, '#22d3ee')
        + textLines(340, 395, [`@${user}`], { size: 52 })
        + textLines(340, 462, ['TikTok'], { size: 36, fill: '#9a9aa8', weight: 'normal' })
        + textLines(140, 620, wrapText(quote, 30, 6), { size: 54, lh: 1.35 })
        + (likes ? pill(140, 740, `${likes} suka`, '#22d3ee') : '');
      return canvasOut(svgDoc(1080, 1080, '#22d3ee', inner), 1080, 1080, { username: user, text: quote });
    }

    case 'igstory': {
      const user = username || name || 'revinza';
      const photo = await mainImage(params, files);
      const avatar = await avatarImage(params, files);
      if (!photo && !text) throw bad('isi parameter text atau upload foto field "image"');
      const inner = (photo
        ? imageCover(60, 60, 960, 1800, photo, '#f472b6', 'cov', user)
        : panel(60, 60, 960, 1800, 48))
        + `<rect x="60" y="60" width="960" height="1800" rx="48" fill="#000000" opacity="0.28"/>`
        + `<rect x="110" y="120" width="860" height="10" rx="5" fill="#ffffff" opacity="0.85"/>`
        + avatarSvg(190, 270, 64, avatar, user, '#f472b6')
        + textLines(290, 292, [`@${user}`], { size: 52 })
        + (text ? textLines(540, 980, wrapText(text, 24, 6), { size: 68, anchor: 'middle', lh: 1.35 }) : '');
      return canvasOut(svgDoc(1080, 1920, '#f472b6', inner), 1080, 1920, { username: user, text: text || null });
    }

    case 'spotifycover': {
      const song = need(params, ['title', 'judul', 'song', 'lagu'], 'title',
        '?title=Dear God&artist=Avenged Sevenfold', 120);
      const cover = await mainImage(params, files);
      const inner = panel(70, 70, 940, 940)
        + imageCover(150, 140, 780, 620, cover, '#34d399', 'cov', song)
        + textLines(150, 880, wrapText(song, 30, 1), { size: 64 })
        + (artist ? textLines(150, 950, [artist], { size: 44, fill: '#c9c9d4', weight: 'normal' }) : '')
        + pill(760, 880, 'Spotify', '#34d399');
      return canvasOut(svgDoc(1080, 1080, '#34d399', inner), 1080, 1080, {
        title: song, artist: artist || null,
        note: 'Cover generik buatan Revinza API. format=svg untuk gambar langsung.',
      });
    }

    case 'profile-yt': {
      const channel = need(params, ['name', 'nama', 'channel', 'username'], 'name',
        '?name=Revinza&username=revinza&subscribers=1 jt', 80);
      const subs = str(params, ['subscribers', 'subscriber', 'subs'], 40);
      const banner = await mainImage(params, files);
      const avatar = await avatarImage(params, files);
      const inner = imageCover(60, 60, 1480, 380, banner, '#fb7185', 'cov', channel)
        + avatarSvg(260, 600, 130, avatar, channel, '#fb7185')
        + textLines(450, 570, wrapText(channel, 30, 1), { size: 72 })
        + textLines(450, 650, [
          username ? `@${username}` : null,
          subs ? `${subs} subscriber` : null,
        ].filter(Boolean).join('  •  ') ? [[username ? `@${username}` : null, subs ? `${subs} subscriber` : null].filter(Boolean).join('  •  ')] : [],
        { size: 42, fill: '#c9c9d4', weight: 'normal' })
        + pill(450, 710, 'Subscribe', '#fb7185');
      return canvasOut(svgDoc(1600, 900, '#fb7185', inner), 1600, 900, {
        name: channel, username: username || null, subscribers: subs || null,
        note: 'Kartu channel generik buatan Revinza API. format=svg untuk gambar langsung.',
      });
    }

    case 'posterlagu': {
      const song = need(params, ['title', 'judul', 'song', 'lagu'], 'title',
        '?title=Dear God&artist=Avenged Sevenfold', 120);
      const lyricLine = str(params, ['lyrics', 'lirik', 'text', 'quote'], 400);
      const cover = await mainImage(params, files);
      const bars = Array.from({ length: 24 }, (_, i) => {
        const x = 140 + i * 34;
        const dur = (0.7 + (i % 5) * 0.13).toFixed(2);
        return `<rect x="${x}" y="1120" width="18" height="60" rx="9" fill="${accent}">`
          + `<animate attributeName="height" values="30;110;45;90;30" dur="${dur}s" repeatCount="indefinite"/>`
          + `<animate attributeName="y" values="1150;1070;1135;1090;1150" dur="${dur}s" repeatCount="indefinite"/></rect>`;
      }).join('');
      const inner = imageCover(190, 110, 700, 700, cover, accent, 'cov', song)
        + textLines(540, 930, wrapText(song, 28, 2), { size: 76, anchor: 'middle' })
        + (artist ? textLines(540, 1010, [artist], { size: 46, fill: '#c9c9d4', weight: 'normal', anchor: 'middle' }) : '')
        + bars
        + (lyricLine ? textLines(540, 1260, wrapText(lyricLine, 38, 2), { size: 40, fill: '#e5e7eb', weight: 'normal', anchor: 'middle' }) : '');
      const out = canvasOut(svgDoc(1080, 1350, accent, inner), 1080, 1350, {
        title: song, artist: artist || null, animated: true,
      });
      out.note = 'Poster lagu format SVG animasi equalizer (bukan MP4). Tambahkan format=svg untuk gambar langsung.';
      return saveJob(kind, out);
    }

    case 'meme-hamburger': {
      const top = str(params, ['top', 'atas', 'text', 'title'], 160);
      const bottom = str(params, ['bottom', 'bawah', 'caption'], 160);
      if (!top && !bottom) throw bad('isi parameter text/top dan/atau bottom, contoh: ?top=lapar&bottom=burger dulu');
      const photo = await mainImage(params, files);
      const burger = photo
        ? imageCover(190, 300, 700, 500, photo, '#fb923c', 'cov', 'Burger')
        : `<g><animateTransform attributeName="transform" type="translate" values="0 0;0 -26;0 0" dur="1.6s" repeatCount="indefinite"/>`
          + `<ellipse cx="540" cy="420" rx="330" ry="150" fill="#f59e0b"/>`
          + `<ellipse cx="540" cy="390" rx="300" ry="120" fill="#fbbf24"/>`
          + `<path d="M220 540 q80 70 160 0 q80 70 160 0 q80 70 160 0 q80 70 160 0 l0 46 l-640 0 z" fill="#22c55e"/>`
          + `<rect x="230" y="600" width="620" height="74" rx="37" fill="#92400e"/>`
          + `<path d="M240 690 l600 0 l-70 92 l-90 -62 l-110 84 l-120 -80 l-90 58 z" fill="#facc15"/>`
          + `<ellipse cx="540" cy="800" rx="320" ry="104" fill="#f59e0b"/>`
          + `<ellipse cx="540" cy="772" rx="290" ry="78" fill="#fbbf24"/></g>`;
      const memeText = (txt, y) => wrapText(txt.toUpperCase(), 22, 2).map((l, i) => (
        `<text x="540" y="${y + i * 86}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="76" font-weight="bold" fill="#ffffff" stroke="#000000" stroke-width="10" paint-order="stroke">${esc(l)}</text>`)).join('');
      const inner = panel(60, 60, 960, 960)
        + burger
        + (top ? memeText(top, 210) : '')
        + (bottom ? memeText(bottom, 960) : '');
      const out = canvasOut(svgDoc(1080, 1080, '#fb923c', inner), 1080, 1080, {
        top: top || null, bottom: bottom || null, animated: !photo,
      });
      out.note = 'Meme format SVG (animasi burger bila tanpa foto), bukan MP4/GIF. Tambahkan format=svg untuk gambar langsung.';
      return saveJob(kind, out);
    }

    default:
      throw bad(`canvas ${kind} tidak dikenal`);
  }
}

// Edit gambar lokal sederhana: filter warna SVG di atas foto asli.
// Bukan AI generatif dan dilabeli begitu di respons.
function canvasEditImage(photo, prompt, accent, mode) {
  const p = String(prompt || '').toLowerCase();
  const saturate = /hitam putih|black and white|bw|monokrom/.test(p) ? 0
    : /vintage|retro|sepia/.test(p) ? 0.65 : 1.35;
  const inner = `<defs><filter id="edit"><feColorMatrix type="saturate" values="${saturate}"/>`
    + `<feComponentTransfer><feFuncR type="linear" slope="1.12" intercept="-0.06"/>`
    + `<feFuncG type="linear" slope="1.12" intercept="-0.06"/>`
    + `<feFuncB type="linear" slope="1.12" intercept="-0.06"/></feComponentTransfer></filter>`
    + `<clipPath id="cov"><rect x="70" y="70" width="940" height="800" rx="36"/></clipPath></defs>`
    + `<image href="${esc(photo)}" x="70" y="70" width="940" height="800" preserveAspectRatio="xMidYMid slice" clip-path="url(#cov)" filter="url(#edit)"/>`
    + `<rect x="70" y="70" width="940" height="800" rx="36" fill="none" stroke="#ffffff" stroke-opacity="0.18" stroke-width="2"/>`
    + (prompt ? textLines(540, 970, wrapText(prompt, 42, 2), { size: 42, anchor: 'middle', weight: 'normal' }) : '');
  const out = canvasOut(svgDoc(1080, 1080, accent, inner), 1080, 1080, { mode, prompt: prompt || null });
  out.note = 'Edit lokal sederhana (filter warna SVG di atas foto asli), bukan AI generatif img2img. Tambahkan format=svg untuk gambar langsung.';
  return out;
}

/* ================= Stalker: X / Threads / Instagram ================= */

function parseCount(text) {
  if (!text) return null;
  const m = String(text).replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i);
  if (!m) return null;
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] || '').toUpperCase()] || 1;
  const n = Number.parseFloat(m[1]) * mult;
  return Number.isFinite(n) ? Math.round(n) : null;
}
function countsFromDescription(desc) {
  const out = { followers: null, following: null, posts: null };
  if (!desc) return out;
  const grab = (re) => {
    const m = desc.match(re);
    return m ? parseCount(m[1]) : null;
  };
  out.followers = grab(/([\d.,]+\s*[KMB]?)\s*(?:Followers|Pengikut)/i);
  out.following = grab(/([\d.,]+\s*[KMB]?)\s*(?:Following|Mengikuti)/i);
  out.posts = grab(/([\d.,]+\s*[KMB]?)\s*(?:Posts|Postingan|Tweets|Tweet)/i);
  return out;
}

async function stalkMetaProfile(platform, usernameInput, profileUrl, contoh) {
  const username = cleanUsername(usernameInput, contoh);
  const url = profileUrl(username);
  let status = null;
  let html = '';
  try {
    const got = await ambilTeks(url, { headers: { 'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8' } });
    status = got.status;
    html = got.html;
  } catch (e) {
    return {
      platform, username, name: null, bio: null, avatar: null,
      followers: null, following: null, posts: null, verified: null,
      url, sourceStatus: `gagal dihubungi: ${e.message}`,
      note: 'Profil tidak terbaca publik saat ini; field yang tidak publik bernilai null, tidak dikarang.',
    };
  }
  const ogTitle = metaContent(html, 'og:title') || metaContent(html, 'twitter:title')
    || stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '') || null;
  const ogDesc = metaContent(html, 'og:description') || metaContent(html, 'twitter:description')
    || metaContent(html, 'description');
  const avatar = metaContent(html, 'og:image') || metaContent(html, 'twitter:image');
  const counts = countsFromDescription(ogDesc);
  // Judul og umumnya "Nama (@username)" atau "Nama • Instagram".
  let name = null;
  if (ogTitle) {
    name = ogTitle
      .replace(/\s*\(@[^)]+\)\s*$/, '')
      .replace(/\s*[•|]\s*(Instagram|Threads|X|Twitter).*$/i, '')
      .replace(/^@\S+\s*[•|]\s*/, '')
      .trim() || null;
    if (name && /^(@?\w+)$/.test(name) && name.replace(/^@/, '').toLowerCase() === username.toLowerCase()) name = null;
  }
  const generik = ogTitle && /^(log in|login|sign up|instagram|threads|x|twitter)\b/i.test(ogTitle)
    && !ogDesc && !avatar;
  const terbaca = Boolean((ogTitle || ogDesc || avatar) && !generik) && status < 400;
  return {
    platform, username,
    name: terbaca ? name : null,
    bio: terbaca ? ogDesc : null,
    description: terbaca ? ogDesc : null,
    avatar: terbaca ? avatar : null,
    followers: terbaca ? counts.followers : null,
    following: terbaca ? counts.following : null,
    posts: terbaca ? counts.posts : null,
    verified: null,
    url,
    sourceStatus: status ? `HTTP ${status}` : null,
    note: terbaca
      ? 'Data dari meta publik halaman profil; field yang tidak tampil publik (verified, jumlah pasti bila tidak tertulis) bernilai null.'
      : `Profil tidak terbaca publik saat ini (HTTP ${status}, mungkin login wall/anti-bot/akun tidak ada). Field bernilai null, tidak dikarang.`,
  };
}

async function stalkX(params) {
  const username = cleanUsername(str(params, ['username', 'user', 'q'], 100), '?username=elonmusk');
  // Halaman x.com sering shell JS tanpa meta dari IP server; API publik
  // FxTwitter/VxTwitter (tanpa key) jadi sumber utama, meta cadangan.
  for (const base of ['https://api.fxtwitter.com', 'https://api.vxtwitter.com']) {
    try {
      const d = await ambilJson(`${base}/${encodeURIComponent(username)}`, { timeoutMs: 12000 });
      const u = d?.user || d;
      if (u && (u.screen_name || u.username || u.name)) {
        return {
          platform: 'x', username: u.screen_name || u.username || username,
          name: u.name || null,
          bio: u.description || u.bio || null,
          description: u.description || u.bio || null,
          avatar: u.avatar_url || u.profile_image_url_https || u.profile_pic_url || null,
          banner: u.banner_url || u.profile_banner_url || null,
          followers: u.followers ?? u.followers_count ?? null,
          following: u.following ?? u.following_count ?? u.friends_count ?? null,
          posts: u.tweets ?? u.statuses_count ?? u.media_count ?? null,
          likes: u.likes ?? u.favourites_count ?? null,
          verified: typeof u.verified === 'boolean' ? u.verified : null,
          url: `https://x.com/${username}`,
          source: base.replace('https://api.', ''),
          sourceStatus: 'ok',
          note: 'Data profil publik X; field yang tidak diberikan sumber bernilai null.',
        };
      }
    } catch { /* coba sumber berikutnya */ }
  }
  return stalkMetaProfile('x', username,
    (u) => `https://x.com/${encodeURIComponent(u)}`, '?username=elonmusk');
}
const stalkThreads = (params) => stalkMetaProfile(
  'threads', str(params, ['username', 'user', 'q'], 100),
  (u) => `https://www.threads.net/@${encodeURIComponent(u)}`, '?username=zuck');
const stalkInstagram = (params) => stalkMetaProfile(
  'instagram', str(params, ['username', 'user', 'q'], 100),
  (u) => `https://www.instagram.com/${encodeURIComponent(u)}/`, '?username=instagram');

/* ================= Stalker: FF / ML ================= */
// Nickname game hanya dari validator publik yang benar-benar membalas;
// kalau tidak ada yang membalas, struktur field null + catatan jujur.
async function cobaValidator(url) {
  try {
    const res = await ambil(url, { timeoutMs: 8000, headers: { Accept: 'application/json' } });
    if (!res.ok) return { ok: false, status: `HTTP ${res.status}` };
    const text = await res.text();
    let j = null;
    try { j = JSON.parse(text); } catch { /* bukan JSON */ }
    const pick = (obj) => {
      if (!obj || typeof obj !== 'object') return null;
      for (const key of ['nickname', 'name', 'username', 'ign', 'playerName']) {
        if (typeof obj[key] === 'string' && obj[key].trim()) return obj[key].trim();
      }
      for (const key of ['data', 'result', 'player']) {
        const inner = pick(obj[key]);
        if (inner) return inner;
      }
      return null;
    };
    const nickname = pick(j);
    if (nickname && !/^(not found|invalid|error|null)$/i.test(nickname)) {
      return { ok: true, nickname, raw: j };
    }
    return { ok: false, status: 'validator membalas tanpa nickname' };
  } catch (e) {
    return { ok: false, status: e.message };
  }
}

async function stalkGame(kind, params) {
  const isFF = kind === 'ff';
  const id = need(params, ['id', 'uid', 'userId'], 'id',
    isFF ? '?id=123456789&region=ID' : '?id=12345678&zone=1234', 40);
  if (!/^\d{4,20}$/.test(id)) throw bad('isi parameter id angka yang valid');
  const zone = isFF
    ? str(params, ['region', 'zone', 'server'], 20).toUpperCase()
    : str(params, ['zone', 'server', 'region'], 20);
  if (!isFF && !/^\d{1,10}$/.test(zone)) throw bad('isi parameter zone angka server ML, contoh: ?id=12345678&zone=1234');
  const usernameInput = str(params, ['username', 'nickname', 'name'], 60) || null;

  const template = isFF ? config.ffValidatorUrl : config.mlValidatorUrl;
  const candidates = [];
  if (template) {
    candidates.push({
      source: 'validator-konfigurasi-server',
      url: template.replaceAll('{id}', encodeURIComponent(id))
        .replaceAll('{zone}', encodeURIComponent(zone || ''))
        .replaceAll('{region}', encodeURIComponent(zone || '')),
    });
  }
  candidates.push({
    source: 'api.isan.eu.org',
    url: isFF
      ? `https://api.isan.eu.org/nickname/ff?id=${encodeURIComponent(id)}`
      : `https://api.isan.eu.org/nickname/ml?id=${encodeURIComponent(id)}&server=${encodeURIComponent(zone)}`,
  });

  const attempts = [];
  for (const c of candidates) {
    const hasil = await cobaValidator(c.url);
    attempts.push(`${c.source}: ${hasil.ok ? 'ok' : hasil.status}`);
    if (hasil.ok) {
      return {
        platform: isFF ? 'freefire' : 'mobilelegends',
        id, zone: zone || null, region: isFF ? (zone || null) : null,
        nickname: hasil.nickname, username: hasil.nickname,
        level: null, rank: null, avatar: null,
        source: c.source, sourceStatus: 'ok',
        note: 'Nickname dari validator publik; level/rank/avatar tidak publik dari sumber ini, jadi null.',
      };
    }
  }
  return {
    platform: isFF ? 'freefire' : 'mobilelegends',
    id, zone: zone || null, region: isFF ? (zone || null) : null,
    nickname: null, username: usernameInput,
    level: null, rank: null, avatar: null,
    source: null, sourceStatus: attempts.join('; '),
    note: 'Validator nickname publik tidak membalas untuk ID ini saat ini, jadi nickname/level/rank null dan tidak dikarang. Username yang kamu kirim hanya dipantulkan apa adanya.',
  };
}
const stalkFF = (params) => stalkGame('ff', params);
const stalkML = (params) => stalkGame('ml', params);

/* ================= Stalker: Roblox diperkaya ================= */

async function stalkRobloxRich(input) {
  const base = await extraService.stalkRoblox(input);
  const id = base.id;
  const [groups, badges, games, presence, history] = await Promise.all([
    ambilJson(`https://groups.roblox.com/v1/users/${id}/groups/roles`).catch(() => null),
    ambilJson(`https://badges.roblox.com/v1/users/${id}/badges?limit=10&sortOrder=Desc`).catch(() => null),
    ambilJson(`https://games.roblox.com/v2/users/${id}/games?accessFilter=Public&limit=10&sortOrder=Desc`).catch(() => null),
    ambilJson('https://presence.roblox.com/v1/presence/users', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userIds: [Number(id)] }),
    }).catch(() => null),
    ambilJson(`https://users.roblox.com/v1/users/${id}/username-history?limit=10&sortOrder=Desc`).catch(() => null),
  ]);
  const presenceRow = presence?.userPresences?.[0] || null;
  return {
    ...base,
    groups: groups?.data ? groups.data.slice(0, 20).map((g) => ({
      id: g.group?.id ?? null, name: g.group?.name || null,
      memberCount: g.group?.memberCount ?? null,
      role: g.role?.name || null, rank: g.role?.rank ?? null,
    })) : null,
    badges: badges?.data ? badges.data.slice(0, 10).map((b) => ({
      id: b.id, name: b.name || null, description: b.description || null,
      awardedAt: b.awardedDate || null,
    })) : null,
    games: games?.data ? games.data.slice(0, 10).map((g) => ({
      id: g.id, name: g.name || null, visits: g.placeVisits ?? null,
      createdAt: g.created || null, updatedAt: g.updated || null,
    })) : null,
    presence: presenceRow ? {
      type: presenceRow.userPresenceType ?? null,
      lastLocation: presenceRow.lastLocation || null,
      lastOnline: presenceRow.lastOnline || null,
      placeId: presenceRow.placeId ?? null,
    } : null,
    usernameHistory: history?.data ? history.data.map((h) => h.name).filter(Boolean) : null,
    note: 'Data publik Roblox; bagian yang sumbernya gagal bernilai null.',
  };
}

module.exports = {
  downloadYtDownload, downloadYtMusik,
  searchSpotify, searchTemplateviral, searchAuralys, searchPinterest,
  toolsAmfinder, toolsTempmail, toolsHd, toolsRemovebg,
  canvasParity, canvasJobStatus,
  stalkX, stalkThreads, stalkInstagram, stalkFF, stalkML, stalkRobloxRich,
  detectImage, needImageFile,
  // Diekspor untuk tes lokal parser.
  _parseTemplateList: parseTemplateList,
  _countsFromDescription: countsFromDescription,
  _classifyPreset: classifyPreset,
};
