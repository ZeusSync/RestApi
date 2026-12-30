'use strict';
// Play lagu FULL: cari video lagu, ambil stream audio utuh (bukan preview
// 30 detik), lalu sajikan lewat proxy bertanda tangan di domain Revinza
// sendiri supaya bot tinggal kirim URL-nya sebagai audio WhatsApp.
// Tanpa dependency tambahan dan tanpa key siapa pun.

const crypto = require('crypto');
const config = require('../config/env');
const searchService = require('./searchService');
const { youtubeVideoId } = require('./downloadService');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const MAX_DURATION_SECONDS = 15 * 60; // lagu wajar, bukan konser 2 jam
const MAX_BYTES = 25 * 1024 * 1024; // batas aman kirim audio WhatsApp
const SIGN_TTL_SECONDS = 2 * 60 * 60;

function gagal503(pesan) {
  const e = new Error(pesan);
  e.statusCode = 503;
  return e;
}

async function ambil(url, opsi = {}, timeoutMs = 30000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...opsi,
      signal: ctrl.signal,
      headers: { 'User-Agent': UA, ...(opsi.headers || {}) },
    });
  } catch (e) {
    throw gagal503(e.name === 'AbortError'
      ? 'Sumber lagu lambat/tidak merespons, coba lagi sebentar.'
      : 'Gagal menghubungi sumber lagu, coba lagi sebentar.');
  } finally { clearTimeout(timer); }
}

// Durasi hasil search bisa "4:43" atau "4.43" (locale ID).
function parseDuration(text) {
  if (!text) return null;
  const parts = String(text).trim().split(/[:.]/).map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => !Number.isFinite(n))) return null;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

// Minta data player. Beberapa client mengembalikan URL audio langsung
// (tanpa signature cipher) untuk video publik; coba berurutan karena
// client tertentu kadang kena cek bot / batas wilayah.
const PLAYER_CLIENTS = [
  { name: '5', version: '20.10.4', context: {
    clientName: 'IOS', clientVersion: '20.10.4', deviceModel: 'iPhone16,2',
    osName: 'iOS', osVersion: '18.3.2.22D82', hl: 'en', gl: 'US' } },
  { name: '3', version: '20.10.38', context: {
    clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 30,
    osName: 'Android', osVersion: '11', hl: 'en', gl: 'US' } },
  { name: '28', version: '1.65.10', context: {
    clientName: 'ANDROID_VR', clientVersion: '1.65.10',
    deviceMake: 'Oculus', deviceModel: 'Quest 3',
    androidSdkVersion: 32, osName: 'Android', osVersion: '12L', hl: 'en', gl: 'US' } },
];

async function playerOnce(videoId, client) {
  const res = await ambil('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-YouTube-Client-Name': client.name,
      'X-YouTube-Client-Version': client.version,
      Origin: 'https://www.youtube.com',
    },
    body: JSON.stringify({
      context: { client: client.context },
      videoId,
      playbackContext: { contentPlaybackContext: { html5Preference: 'HTML5_PREF_WANTS' } },
      contentCheckOk: true,
      racyCheckOk: true,
    }),
  });
  if (!res.ok) throw gagal503(`Sumber lagu membalas HTTP ${res.status}, coba lagi sebentar.`);
  let j;
  try { j = await res.json(); } catch { throw gagal503('Sumber lagu membalas data tidak valid, coba lagi sebentar.'); }
  const status = j?.playabilityStatus?.status;
  if (status && status !== 'OK') {
    throw gagal503('Lagu ini tidak bisa diputar dari sumbernya (mungkin dibatasi wilayah/usia). Coba judul lain.');
  }
  const formats = (j?.streamingData?.adaptiveFormats || [])
    .filter((f) => String(f.mimeType || '').startsWith('audio/') && f.url)
    .filter((f) => !f.contentLength || Number(f.contentLength) <= MAX_BYTES)
    .sort((a, b) => {
      // Utamakan m4a (paling kompatibel di WhatsApp), lalu bitrate tertinggi <=192k.
      const mp4 = (f) => (String(f.mimeType).includes('mp4') ? 1 : 0);
      if (mp4(b) !== mp4(a)) return mp4(b) - mp4(a);
      const cap = (f) => Math.min(Number(f.bitrate || 0), 192000);
      return cap(b) - cap(a);
    });
  if (!formats.length) throw gagal503('Stream audio full tidak tersedia untuk lagu ini saat ini. Coba lagi sebentar.');
  return { details: j.videoDetails || {}, format: formats[0] };
}

async function playerInfo(videoId) {
  let lastErr = null;
  for (const client of PLAYER_CLIENTS) {
    try { return await playerOnce(videoId, client); } catch (e) { lastErr = e; }
  }
  throw lastErr || gagal503('Sumber lagu tidak merespons, coba lagi sebentar.');
}

function sign(videoId, exp) {
  const secret = config.sessionSecret || config.apiKey || 'revinza-play-dev';
  return crypto.createHmac('sha256', secret).update(`${videoId}.${exp}`).digest('hex').slice(0, 32);
}

function verifySign(videoId, exp, sig) {
  const expNum = Number(exp);
  if (!/^[\w-]{11}$/.test(videoId || '') || !Number.isFinite(expNum)) return false;
  if (expNum < Math.floor(Date.now() / 1000)) return false;
  const expected = sign(videoId, expNum);
  const a = Buffer.from(String(sig || ''));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function baseUrl(req) {
  const proto = String(req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  const host = req.get('x-forwarded-host') || req.get('host');
  return `${proto}://${host}`;
}

// GET /api/download/lagu?q=... (alias /api/play) atau ?url=<link youtube>
async function playLagu(req, input) {
  let videoId = null;
  let found = null;
  const raw = String(input || '').trim();
  if (/^https?:\/\//i.test(raw)) {
    try { videoId = youtubeVideoId(new URL(raw)); } catch { videoId = null; }
    if (!videoId) throw new Error('Link bukan video yang valid. Contoh: /api/download/lagu?q=dear god');
  } else {
    const hasil = await searchService.youtubeSearch(raw, 8);
    const kandidat = hasil.results.filter((r) => {
      const d = parseDuration(r.duration);
      return d === null || (d >= 30 && d <= MAX_DURATION_SECONDS);
    });
    // Video resmi kadang dibatasi sumbernya; coba kandidat berikutnya
    // (lyrics/audio version) sebelum menyerah.
    let lastErr = null;
    for (const c of (kandidat.length ? kandidat : hasil.results).slice(0, 5)) {
      try {
        const info = await playerInfo(c.id);
        found = c; videoId = c.id;
        return finish(req, raw, found, videoId, info);
      } catch (e) { lastErr = e; }
    }
    throw lastErr || gagal503('Lagu tidak ditemukan.');
  }

  const info = await playerInfo(videoId);
  return finish(req, raw, found, videoId, info);
}

function finish(req, raw, found, videoId, info) {
  const { details, format } = info;
  const durationSeconds = Number(details.lengthSeconds) || parseDuration(found?.duration) || null;
  if (durationSeconds && durationSeconds > MAX_DURATION_SECONDS) {
    throw gagal503('Lagunya kepanjangan (maks 15 menit). Coba versi yang lebih pendek.');
  }
  const exp = Math.floor(Date.now() / 1000) + SIGN_TTL_SECONDS;
  const audioUrl = `${baseUrl(req)}/api/download/lagu/audio?id=${videoId}&exp=${exp}&sig=${sign(videoId, exp)}`;
  const mime = String(format.mimeType || 'audio/mp4').split(';')[0];
  return {
    title: details.title || found?.title || raw,
    artist: details.author || found?.channel || null,
    channel: details.author || found?.channel || null,
    durationSeconds,
    duration: found?.duration || null,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    cover: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    // Audio FULL lewat proxy Revinza (bertanda tangan, berlaku 2 jam).
    audio: audioUrl,
    audioUrl,
    mimeType: mime,
    bitrate: format.bitrate || null,
    sizeBytes: format.contentLength ? Number(format.contentLength) : null,
    full: true,
    note: 'Audio full, bukan preview 30 detik. Link audio berlaku 2 jam.',
  };
}

// Stream proxy: ambil ulang URL audio segar lalu pipe ke pemanggil.
async function streamAudio(videoId, req, res) {
  const { details, format } = await playerInfo(videoId);
  const headers = {};
  if (req.get('range')) headers.Range = req.get('range');
  const upstream = await ambil(format.url, { headers }, 120000);
  if (!upstream.ok && upstream.status !== 206) {
    throw gagal503(`Sumber lagu membalas HTTP ${upstream.status}, coba lagi sebentar.`);
  }
  const length = Number(upstream.headers.get('content-length') || format.contentLength || 0);
  if (length > MAX_BYTES) throw gagal503('File audionya kegedean (maks 25 MB).');
  const mime = String(format.mimeType || upstream.headers.get('content-type') || 'audio/mp4').split(';')[0];
  const ext = mime.includes('webm') ? 'webm' : 'm4a';
  const safeTitle = String(details.title || 'lagu').replace(/[^\w\- ]+/g, '').trim().slice(0, 80) || 'lagu';
  res.status(upstream.status === 206 ? 206 : 200);
  res.set({
    'Content-Type': mime,
    'Content-Disposition': `inline; filename="${safeTitle}.${ext}"`,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=3600',
  });
  if (upstream.headers.get('content-length')) res.set('Content-Length', upstream.headers.get('content-length'));
  if (upstream.headers.get('content-range')) res.set('Content-Range', upstream.headers.get('content-range'));
  if (!upstream.body) throw gagal503('Stream audio kosong dari sumbernya.');
  const { Readable } = require('stream');
  await new Promise((resolve, reject) => {
    const src = Readable.fromWeb(upstream.body);
    src.on('error', reject);
    res.on('error', reject);
    res.on('finish', resolve);
    res.on('close', resolve);
    src.pipe(res);
  });
}

module.exports = { playLagu, streamAudio, verifySign, parseDuration, MAX_DURATION_SECONDS, MAX_BYTES };
