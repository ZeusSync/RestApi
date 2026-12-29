'use strict';
// Download tahap 2: TikTok (logika sama dengan plugin tiktok.js milik Rev:
// API publik tikwm), YouTube (oEmbed resmi + thumbnail), dan extractor media
// umum dari halaman publik (pakai scraper yang sudah ada).
// Batas jujur: YouTube tidak memberi link stream mp4/mp3 publik tanpa login,
// jadi endpoint youtube mengembalikan metadata + thumbnail + embed, bukan file.
// Instagram/Facebook butuh login/anti-bot, tidak dibangun sebagai endpoint khusus.

const { scrapeUrl, isPrivateHost } = require('./scraperService');

const TIMEOUT_MS = 30000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

async function ambil(url, opsi = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...opsi,
      signal: ctrl.signal,
      headers: { 'User-Agent': UA, ...(opsi.headers || {}) },
    });
  } catch (e) {
    throw new Error(e.name === 'AbortError'
      ? 'Timeout, sumbernya lambat/tidak merespons.'
      : `Gagal menghubungi sumber: ${e.message}`);
  } finally { clearTimeout(timer); }
}

function parsePublicUrl(input, contoh) {
  let url;
  try { url = new URL(String(input || '').trim()); } catch {
    throw new Error(`URL tidak valid. Contoh: ${contoh}`);
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Hanya URL http/https yang didukung.');
  if (isPrivateHost(url.hostname)) throw new Error('Alamat lokal/privat tidak bisa diakses.');
  return url;
}

function hostMatches(host, domains) {
  const h = host.toLowerCase();
  return domains.some((d) => h === d || h.endsWith(`.${d}`));
}

async function tiktokDownload(input) {
  const url = parsePublicUrl(input, 'https://www.tiktok.com/@user/video/1234567890');
  if (!hostMatches(url.hostname, ['tiktok.com'])) {
    throw new Error('Link bukan TikTok. Contoh: https://vm.tiktok.com/xxxxxx/');
  }
  const res = await ambil(`https://www.tikwm.com/api/?url=${encodeURIComponent(url.href)}`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`Sumber TikTok membalas HTTP ${res.status}, coba lagi sebentar.`);
  let json;
  try { json = await res.json(); } catch { throw new Error('Sumber TikTok membalas data tidak valid, coba lagi sebentar.'); }
  if (!json || json.code !== 0 || !json.data) {
    throw new Error('Gagal mengambil data TikTok. Pastikan link valid dan videonya tidak di-private.');
  }
  const d = json.data;
  const images = Array.isArray(d.images) ? d.images : [];
  return {
    platform: 'tiktok',
    id: d.id || null,
    title: d.title || null,
    author: d.author ? {
      username: d.author.unique_id || null,
      nickname: d.author.nickname || null,
      avatar: d.author.avatar || null,
    } : null,
    cover: d.cover || d.origin_cover || null,
    durationSeconds: d.duration ?? null,
    // play = tanpa watermark, wmplay = dengan watermark, hdplay = HD bila ada.
    video: images.length ? null : (d.play || null),
    videoWatermark: d.wmplay || null,
    videoHd: d.hdplay || null,
    audio: d.music || d.music_info?.play_url || null,
    musicTitle: d.music_info?.title || null,
    images,
    stats: {
      likes: d.digg_count ?? null,
      comments: d.comment_count ?? null,
      shares: d.share_count ?? null,
      plays: d.play_count ?? null,
    },
    sourceUrl: url.href,
  };
}

function youtubeVideoId(url) {
  if (hostMatches(url.hostname, ['youtu.be'])) {
    const id = url.pathname.split('/').filter(Boolean)[0];
    return /^[\w-]{11}$/.test(id || '') ? id : null;
  }
  if (!hostMatches(url.hostname, ['youtube.com', 'youtube-nocookie.com'])) return null;
  const v = url.searchParams.get('v');
  if (/^[\w-]{11}$/.test(v || '')) return v;
  const m = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([\w-]{11})/);
  return m ? m[1] : null;
}

async function youtubeDownload(input) {
  const url = parsePublicUrl(input, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  const id = youtubeVideoId(url);
  if (!id) throw new Error('Link bukan video YouTube yang valid. Contoh: https://youtu.be/dQw4w9WgXcQ');
  const watchUrl = `https://www.youtube.com/watch?v=${id}`;
  const res = await ambil(`https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`, {
    headers: { Accept: 'application/json' },
  });
  if (res.status === 401 || res.status === 404) {
    throw new Error('Video tidak ditemukan atau embed dimatikan pemiliknya.');
  }
  if (!res.ok) throw new Error(`YouTube membalas HTTP ${res.status}, coba lagi sebentar.`);
  const j = await res.json();
  return {
    platform: 'youtube',
    id,
    title: j.title || null,
    author: j.author_name || null,
    authorUrl: j.author_url || null,
    url: watchUrl,
    embedUrl: `https://www.youtube.com/embed/${id}`,
    thumbnail: `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`,
    thumbnails: {
      maxres: `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`,
      hq: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      mq: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
    },
    // Jujur: YouTube tidak menyediakan link file mp4/mp3 publik tanpa login.
    video: null,
    audio: null,
    note: 'YouTube tidak memberi link file langsung secara publik; pakai embedUrl/thumbnail di atas.',
  };
}

// Extractor media umum: halaman publik apa pun, ambil og:image/og:video + media di halaman.
async function mediaDownload(input) {
  const url = parsePublicUrl(input, 'https://example.com/postingan');
  const hasil = await scrapeUrl(url.href);
  return {
    platform: 'web',
    url: hasil.url,
    title: hasil.title,
    description: hasil.description,
    siteName: hasil.siteName,
    image: hasil.image,
    video: hasil.video,
    images: hasil.images,
    videos: hasil.videos,
  };
}

module.exports = { tiktokDownload, youtubeDownload, mediaDownload, youtubeVideoId, parsePublicUrl };
