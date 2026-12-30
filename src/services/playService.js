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

// Sumber lagu menolak unduhan tanpa Range dan Range besar (403); yang
// diterima hanya potongan kecil berurutan. Jadi audio diunduh server per
// chunk 512 KiB, diverifikasi utuh, baru disajikan dari buffer dengan
// Content-Length/Range/HEAD yang benar (Baileys gagal fetch stream kalau
// header-nya tidak lengkap). Kalau chunk mana pun ditolak sumbernya,
// endpoint balas 503 jujur dan bot fallback preview, bukan caption
// "full" lalu audio gagal.
const CHUNK_BYTES = 512 * 1024;
const cacheAudio = new Map(); // videoId -> { buffer, mime, title, at }
const CACHE_TTL_MS = 30 * 60 * 1000;

async function downloadFull(format) {
  const totalDiketahui = Number(format.contentLength || 0) || null;
  if (totalDiketahui && totalDiketahui > MAX_BYTES) {
    throw gagal503('File audionya kegedean (maks 25 MB).');
  }
  // Probe cepat: sumber membatasi unduhan hanya ~1 MiB pertama; kalau
  // potongan di offset 1 MiB ditolak, langsung menyerah tanpa mengunduh
  // potongan awal berulang-ulang untuk tiap kandidat.
  if (totalDiketahui && totalDiketahui > 1024 * 1024) {
    const probe = await ambil(format.url, { headers: { Range: 'bytes=1048576-1114111' } }, 30000);
    if (probe.status !== 206 && probe.status !== 200) {
      throw gagal503('Audio full lagu ini ditolak sumbernya saat ini. Coba lagi sebentar atau pakai preview.');
    }
    await probe.arrayBuffer().catch(() => null);
  }
  const potongan = [];
  let total = totalDiketahui;
  let offset = 0;
  while (total === null || offset < total) {
    const akhir = total === null ? offset + CHUNK_BYTES - 1 : Math.min(offset + CHUNK_BYTES - 1, total - 1);
    const upstream = await ambil(format.url, { headers: { Range: `bytes=${offset}-${akhir}` } }, 60000);
    if (upstream.status === 200 && offset === 0) {
      // Sumber tidak mendukung Range tapi mengirim utuh.
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (!buf.length || buf.length > MAX_BYTES) throw gagal503('Stream audio full tidak tersedia untuk lagu ini saat ini.');
      return buf;
    }
    if (upstream.status !== 206) {
      throw gagal503('Audio full lagu ini ditolak sumbernya saat ini. Coba lagi sebentar atau pakai preview.');
    }
    const range = String(upstream.headers.get('content-range') || '');
    const cocok = range.match(/bytes (\d+)-(\d+)\/(\d+)/);
    if (cocok) total = Number(cocok[3]);
    const buf = Buffer.from(await upstream.arrayBuffer());
    if (!buf.length) throw gagal503('Stream audio kosong dari sumbernya.');
    potongan.push(buf);
    offset += buf.length;
    if (offset > MAX_BYTES) throw gagal503('File audionya kegedean (maks 25 MB).');
    if (total === null && buf.length < CHUNK_BYTES) break;
  }
  const buffer = Buffer.concat(potongan);
  if (total !== null && buffer.length !== total) {
    throw gagal503('Audio full tidak terunduh utuh dari sumbernya. Coba lagi sebentar.');
  }
  return buffer;
}

async function audioUtuh(videoId, info) {
  const cached = cacheAudio.get(videoId);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached;
  const buffer = await downloadFull(info.format);
  const mime = String(info.format.mimeType || 'audio/mp4').split(';')[0];
  const entry = { buffer, mime, title: info.details.title || 'lagu', at: Date.now() };
  cacheAudio.set(videoId, entry);
  while (cacheAudio.size > 3) cacheAudio.delete(cacheAudio.keys().next().value);
  return entry;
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
    for (const c of (kandidat.length ? kandidat : hasil.results).slice(0, 3)) {
      try {
        const info = await playerInfo(c.id);
        found = c; videoId = c.id;
        return await finish(req, raw, found, videoId, info);
      } catch (e) { lastErr = e; }
    }
    throw lastErr || gagal503('Lagu tidak ditemukan.');
  }

  const info = await playerInfo(videoId);
  return finish(req, raw, found, videoId, info);
}

async function finish(req, raw, found, videoId, info) {
  const { details, format } = info;
  const durationSeconds = Number(details.lengthSeconds) || parseDuration(found?.duration) || null;
  if (durationSeconds && durationSeconds > MAX_DURATION_SECONDS) {
    throw gagal503('Lagunya kepanjangan (maks 15 menit). Coba versi yang lebih pendek.');
  }
  // Verifikasi audio benar-benar bisa diunduh utuh sebelum mengaku full;
  // hasilnya di-cache untuk stream proxy sesudahnya.
  const entry = await audioUtuh(videoId, info);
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
    sizeBytes: entry.buffer.length,
    full: true,
    note: 'Audio full, bukan preview 30 detik. Link audio berlaku 2 jam.',
  };
}

// Stream proxy: sajikan buffer yang sudah terverifikasi utuh, dengan
// Content-Length, Accept-Ranges, Range, dan HEAD yang benar supaya
// Baileys/browser tidak gagal fetch stream.
async function streamAudio(videoId, req, res) {
  const cached = cacheAudio.get(videoId);
  const entry = cached && Date.now() - cached.at < CACHE_TTL_MS
    ? cached
    : await audioUtuh(videoId, await playerInfo(videoId));
  const { buffer, mime, title } = entry;
  const ext = mime.includes('webm') ? 'webm' : mime.includes('mpeg') ? 'mp3' : 'm4a';
  const safeTitle = String(title || 'lagu').replace(/[^\w\- ]+/g, '').trim().slice(0, 80) || 'lagu';
  res.set({
    'Content-Type': mime,
    'Content-Disposition': `inline; filename="${safeTitle}.${ext}"`,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=3600',
  });
  const range = String(req.get('range') || '').match(/^bytes=(\d*)-(\d*)$/);
  if (range && (range[1] !== '' || range[2] !== '')) {
    let start = range[1] === '' ? Math.max(buffer.length - Number(range[2]), 0) : Number(range[1]);
    let end = range[1] === '' || range[2] === '' ? buffer.length - 1 : Math.min(Number(range[2]), buffer.length - 1);
    if (start > end || start >= buffer.length) {
      res.set('Content-Range', `bytes */${buffer.length}`);
      return res.status(416).end();
    }
    const slice = buffer.subarray(start, end + 1);
    res.status(206);
    res.set({ 'Content-Range': `bytes ${start}-${end}/${buffer.length}`, 'Content-Length': slice.length });
    return req.method === 'HEAD' ? res.end() : res.end(slice);
  }
  res.status(200);
  res.set('Content-Length', buffer.length);
  return req.method === 'HEAD' ? res.end() : res.end(buffer);
}

module.exports = { playLagu, streamAudio, verifySign, parseDuration, MAX_DURATION_SECONDS, MAX_BYTES };
