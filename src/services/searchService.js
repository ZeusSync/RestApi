'use strict';
// Search tahap 2: YouTube (halaman hasil publik), lagu (iTunes Search API
// publik, ada preview audio 30 detik), lirik (LRCLIB publik), Wikipedia ID,
// dan TikTok (API publik tikwm, logika sama dengan plugin tiktoks.js Rev).
// Semua tanpa API key berbayar dan tanpa login.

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

function clampLimit(value, fallback = 10, max = 25) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(n, max);
}

function textOf(node) {
  if (!node) return null;
  if (node.simpleText) return node.simpleText;
  if (Array.isArray(node.runs)) return node.runs.map((r) => r.text).join('') || null;
  return null;
}

function collectVideoRenderers(node, out, seen) {
  if (!node || typeof node !== 'object' || out.length >= 50) return;
  if (node.videoRenderer && node.videoRenderer.videoId && !seen.has(node.videoRenderer.videoId)) {
    seen.add(node.videoRenderer.videoId);
    out.push(node.videoRenderer);
  }
  for (const v of Object.values(node)) {
    if (v && typeof v === 'object') collectVideoRenderers(v, out, seen);
    if (out.length >= 50) return;
  }
}

async function youtubeSearch(q, limit) {
  const res = await ambil(
    `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
    { headers: { 'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8' } },
  );
  if (!res.ok) throw new Error(`YouTube membalas HTTP ${res.status}, coba lagi sebentar.`);
  const html = await res.text();
  const m = html.match(/var ytInitialData = (\{.+?\});<\/script>/s);
  if (!m) throw new Error('Struktur halaman YouTube berubah, hasil tidak bisa dibaca saat ini.');
  let data;
  try { data = JSON.parse(m[1]); } catch { throw new Error('Data hasil YouTube tidak valid saat ini.'); }
  const renderers = [];
  collectVideoRenderers(data, renderers, new Set());
  const results = renderers.slice(0, clampLimit(limit)).map((v) => ({
    id: v.videoId,
    title: textOf(v.title),
    url: `https://www.youtube.com/watch?v=${v.videoId}`,
    channel: textOf(v.ownerText) || textOf(v.longBylineText),
    duration: textOf(v.lengthText),
    views: textOf(v.viewCountText) || textOf(v.shortViewCountText),
    published: textOf(v.publishedTimeText),
    thumbnail: v.thumbnail?.thumbnails?.at(-1)?.url || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
  }));
  if (!results.length) throw new Error('Tidak ada hasil YouTube untuk kata kunci itu.');
  return { query: q, total: results.length, results };
}

async function laguSearch(q, limit) {
  const res = await ambil(
    `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=${clampLimit(limit)}&country=ID`,
    { headers: { Accept: 'application/json' } },
  );
  if (!res.ok) throw new Error(`Sumber lagu membalas HTTP ${res.status}, coba lagi sebentar.`);
  const j = await res.json();
  const results = (j.results || []).map((r) => ({
    title: r.trackName || null,
    artist: r.artistName || null,
    album: r.collectionName || null,
    genre: r.primaryGenreName || null,
    releaseDate: r.releaseDate || null,
    durationSeconds: r.trackTimeMillis ? Math.round(r.trackTimeMillis / 1000) : null,
    cover: r.artworkUrl100 ? r.artworkUrl100.replace('100x100', '600x600') : null,
    previewAudio: r.previewUrl || null,
    url: r.trackViewUrl || null,
  }));
  if (!results.length) throw new Error('Tidak ada lagu yang cocok untuk kata kunci itu.');
  return { query: q, total: results.length, results };
}

async function lirikSearch(q, limit) {
  const res = await ambil(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, {
    headers: { Accept: 'application/json', 'User-Agent': 'RevinzaAPI/2.2 (https://revinzabotz.eu.cc)' },
  });
  if (!res.ok) throw new Error(`Sumber lirik membalas HTTP ${res.status}, coba lagi sebentar.`);
  const j = await res.json();
  const results = (Array.isArray(j) ? j : []).slice(0, clampLimit(limit)).map((r) => ({
    id: r.id,
    title: r.trackName || null,
    artist: r.artistName || null,
    album: r.albumName || null,
    durationSeconds: r.duration ? Math.round(r.duration) : null,
    instrumental: Boolean(r.instrumental),
    hasLyrics: Boolean(r.plainLyrics),
    lyrics: r.plainLyrics ? String(r.plainLyrics).slice(0, 3500) : null,
  }));
  if (!results.length) throw new Error('Tidak ada lirik yang cocok untuk kata kunci itu.');
  return { query: q, total: results.length, results };
}

async function wikipediaSearch(q, limit) {
  const res = await ambil(
    'https://id.wikipedia.org/w/api.php?action=query&list=search&format=json'
    + `&srlimit=${clampLimit(limit)}&srsearch=${encodeURIComponent(q)}`,
    { headers: { Accept: 'application/json', 'User-Agent': 'RevinzaAPI/2.2 (https://revinzabotz.eu.cc)' } },
  );
  if (!res.ok) throw new Error(`Wikipedia membalas HTTP ${res.status}, coba lagi sebentar.`);
  const j = await res.json();
  const results = (j.query?.search || []).map((r) => ({
    title: r.title,
    snippet: String(r.snippet || '').replace(/<[^>]+>/g, ''),
    url: `https://id.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g, '_'))}`,
    wordCount: r.wordcount ?? null,
    updatedAt: r.timestamp || null,
  }));
  if (!results.length) throw new Error('Tidak ada artikel Wikipedia yang cocok untuk kata kunci itu.');
  return { query: q, total: results.length, results };
}

async function tiktokSearch(q, limit) {
  const res = await ambil('https://www.tikwm.com/api/feed/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      Origin: 'https://www.tikwm.com',
      Referer: 'https://www.tikwm.com/',
    },
    body: new URLSearchParams({
      keywords: q, count: String(clampLimit(limit)), cursor: '0', HD: '1',
    }).toString(),
  });
  if (!res.ok) throw new Error(`Sumber TikTok membalas HTTP ${res.status}, coba lagi sebentar.`);
  let j;
  try { j = await res.json(); } catch { throw new Error('Sumber TikTok membalas data tidak valid, coba lagi sebentar.'); }
  const videos = j?.data?.videos || [];
  const results = videos.map((v) => ({
    id: v.video_id || null,
    title: v.title || null,
    author: v.author?.unique_id || null,
    url: v.author?.unique_id && v.video_id
      ? `https://www.tiktok.com/@${v.author.unique_id}/video/${v.video_id}` : null,
    cover: v.cover || null,
    video: v.play ? (String(v.play).startsWith('http') ? v.play : `https://www.tikwm.com${v.play}`) : null,
    durationSeconds: v.duration ?? null,
    stats: { likes: v.digg_count ?? null, comments: v.comment_count ?? null, plays: v.play_count ?? null },
  }));
  if (!results.length) throw new Error('Tidak ada hasil TikTok untuk kata kunci itu.');
  return { query: q, total: results.length, results };
}

module.exports = { youtubeSearch, laguSearch, lirikSearch, wikipediaSearch, tiktokSearch, clampLimit };
