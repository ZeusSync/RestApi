'use strict';
// Play lagu FULL: cari video lagu, ambil stream audio utuh (bukan preview
// 30 detik), lalu sajikan lewat proxy bertanda tangan di domain Revinza
// sendiri supaya bot tinggal kirim URL-nya sebagai audio WhatsApp.
// Tanpa dependency tambahan dan tanpa key siapa pun.

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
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

async function playerRaw(videoId, client) {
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
    throw gagal503('Video ini tidak bisa diputar dari sumbernya (mungkin dibatasi wilayah/usia). Coba judul lain.');
  }
  return j;
}

async function playerOnce(videoId, client) {
  const j = await playerRaw(videoId, client);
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

// Video MP4 muxed (audio+video dalam satu file, streamingData.formats).
// Format adaptif video-only tidak dipakai karena tanpa audio. Kualitas
// yang tersedia dari sumber biasanya 360p dan kadang 720p; 480p muxed
// jarang ada, jadi dipilih yang terdekat di bawah permintaan, kalau
// tidak ada yang di bawah dipilih yang terkecil di atasnya. Kualitas
// asli selalu dilaporkan apa adanya (actualQuality).
const VIDEO_QUALITIES = [360, 480, 720];
function pilihFormatVideo(formats, quality) {
  const kandidat = (formats || [])
    .filter((f) => f.url && String(f.mimeType || '').startsWith('video/mp4'))
    .filter((f) => Number(f.height) > 0)
    .filter((f) => !f.contentLength || Number(f.contentLength) <= MAX_BYTES)
    .sort((a, b) => Number(a.height) - Number(b.height));
  if (!kandidat.length) return null;
  const diBawah = kandidat.filter((f) => Number(f.height) <= quality);
  return diBawah.length ? diBawah[diBawah.length - 1] : kandidat[0];
}

async function playerVideoOnce(videoId, client, quality) {
  const j = await playerRaw(videoId, client);
  const format = pilihFormatVideo(j?.streamingData?.formats, quality);
  if (!format) {
    throw gagal503('Format video MP4 (audio+video) tidak tersedia untuk video ini saat ini, atau ukurannya di atas 25 MB. Coba kualitas lebih rendah/video lain.');
  }
  const tersedia = [...new Set((j?.streamingData?.formats || [])
    .filter((f) => f.url && String(f.mimeType || '').startsWith('video/mp4') && Number(f.height) > 0)
    .map((f) => Number(f.height)))].sort((a, b) => a - b);
  return { details: j.videoDetails || {}, format, availableQualities: tersedia };
}

async function playerVideoInfo(videoId, quality) {
  let lastErr = null;
  for (const client of PLAYER_CLIENTS) {
    try { return await playerVideoOnce(videoId, client, quality); } catch (e) { lastErr = e; }
  }
  throw lastErr || gagal503('Sumber video tidak merespons, coba lagi sebentar.');
}

// Semua kandidat format muxed dari tiap client: URL dari satu client
// kadang ditolak saat diunduh (range), client lain bisa jalan.
async function playerVideoCandidates(videoId, quality) {
  const out = [];
  const seen = new Set();
  let lastErr = null;
  for (const client of PLAYER_CLIENTS) {
    try {
      const info = await playerVideoOnce(videoId, client, quality);
      if (!seen.has(info.format.url)) { seen.add(info.format.url); out.push(info); }
    } catch (e) { lastErr = e; }
  }
  if (!out.length) throw lastErr || gagal503('Sumber video tidak merespons, coba lagi sebentar.');
  return out;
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

// Tanda tangan stream video mengikat kualitasnya juga, supaya link
// 360p tidak bisa diubah jadi 720p tanpa minta ulang ke endpoint utama.
function signVideo(videoId, quality, exp) {
  const secret = config.sessionSecret || config.apiKey || 'revinza-play-dev';
  return crypto.createHmac('sha256', secret)
    .update(`video.${videoId}.${quality}.${exp}`).digest('hex').slice(0, 32);
}
function verifySignVideo(videoId, quality, exp, sig) {
  const expNum = Number(exp);
  const q = Number(quality);
  if (!/^[\w-]{11}$/.test(videoId || '') || !VIDEO_QUALITIES.includes(q)) return false;
  if (!Number.isFinite(expNum) || expNum < Math.floor(Date.now() / 1000)) return false;
  const expected = signVideo(videoId, q, expNum);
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

async function downloadFull(format, jenis = 'audio', opsi = {}) {
  const totalDiketahui = Number(format.contentLength || 0) || null;
  if (totalDiketahui && totalDiketahui > MAX_BYTES) {
    throw gagal503(`File ${jenis}nya kegedean (maks 25 MB).`);
  }
  const ditolak = () => gagal503(jenis === 'video'
    ? 'Video ini ditolak sumbernya saat ini. Coba lagi sebentar atau kualitas lain.'
    : 'Audio full lagu ini ditolak sumbernya saat ini. Coba lagi sebentar atau pakai preview.');
  // Baca body bisa putus di tengah (terminated) walau header 206;
  // ubah jadi 503 jujur, bukan error mentah ke pemakai.
  async function bacaBuffer(res) {
    try { return Buffer.from(await res.arrayBuffer()); }
    catch { throw ditolak(); }
  }
  // Probe cepat: sumber membatasi unduhan hanya ~1 MiB pertama; kalau
  // potongan di offset 1 MiB ditolak, langsung menyerah tanpa mengunduh
  // potongan awal berulang-ulang untuk tiap kandidat.
  if (totalDiketahui && totalDiketahui > 1024 * 1024) {
    const probe = await ambil(format.url, { headers: { Range: 'bytes=1048576-1114111' } }, 30000);
    if (probe.status !== 206 && probe.status !== 200) throw ditolak();
    await probe.arrayBuffer().catch(() => null);
  }
  // Format muxed video: unduhan Range putus setelah ~512 KiB dari
  // sumbernya, tapi GET tanpa Range mengalir utuh. Jadi video dicoba
  // GET penuh dulu (dengan cap 25 MB saat membaca), audio tetap
  // chunked karena sumber audio menolak GET tanpa Range.
  if (jenis === 'video' && !opsi.skipFullGet) {
    for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await ambil(format.url, {}, 120000);
      if (res.ok && res.body) {
        const declared = Number(res.headers.get('content-length') || 0);
        if (declared > MAX_BYTES) throw gagal503('File videonya kegedean (maks 25 MB).');
        const reader = res.body.getReader();
        const parts = [];
        let received = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          received += value.length;
          if (received > MAX_BYTES) {
            await reader.cancel().catch(() => null);
            throw gagal503('File videonya kegedean (maks 25 MB).');
          }
          parts.push(Buffer.from(value));
        }
        const buffer = Buffer.concat(parts);
        if (buffer.length && (!declared || buffer.length === declared)) return buffer;
        if (buffer.length && declared && buffer.length !== declared) throw ditolak();
      }
    } catch (e) {
      if (e.statusCode === 503 && /kegedean/.test(e.message)) throw e;
      console.error(`[playVideo] GET penuh percobaan ${attempt + 1} gagal:`, e.message);
      // Koneksi sumber kadang putus di tengah; coba lagi, terakhir
      // jatuh ke jalur chunked di bawah sebagai cadangan.
    }
    }
  }
  const potongan = [];
  let total = totalDiketahui;
  let offset = 0;
  while (total === null || offset < total) {
    const akhir = total === null ? offset + CHUNK_BYTES - 1 : Math.min(offset + CHUNK_BYTES - 1, total - 1);
    let buf = null;
    let rangeTotal = null;
    // Satu kali retry per chunk: koneksi sumber kadang putus sesaat.
    for (let attempt = 0; attempt < 2 && !buf; attempt++) {
      const upstream = await ambil(format.url, { headers: { Range: `bytes=${offset}-${akhir}` } }, 60000);
      if (upstream.status === 200 && offset === 0) {
        // Sumber tidak mendukung Range tapi mengirim utuh.
        const utuh = await bacaBuffer(upstream);
        if (!utuh.length || utuh.length > MAX_BYTES) throw gagal503(`Stream ${jenis} full tidak tersedia untuk video ini saat ini.`);
        return utuh;
      }
      if (upstream.status !== 206) {
        if (attempt === 0) continue;
        throw ditolak();
      }
      const cocok = String(upstream.headers.get('content-range') || '')
        .match(/bytes (\d+)-(\d+)\/(\d+)/);
      if (cocok) rangeTotal = Number(cocok[3]);
      try { buf = Buffer.from(await upstream.arrayBuffer()); }
      catch { if (attempt === 1) throw ditolak(); }
      if (buf && !buf.length) buf = null;
    }
    if (!buf) throw gagal503(`Stream ${jenis} kosong dari sumbernya.`);
    if (rangeTotal) total = rangeTotal;
    potongan.push(buf);
    offset += buf.length;
    if (offset > MAX_BYTES) throw gagal503(`File ${jenis}nya kegedean (maks 25 MB).`);
    if (total === null && buf.length < CHUNK_BYTES) break;
  }
  const buffer = Buffer.concat(potongan);
  if (total !== null && buffer.length !== total) {
    throw gagal503(`${jenis === 'video' ? 'Video' : 'Audio full'} tidak terunduh utuh dari sumbernya. Coba lagi sebentar.`);
  }
  return buffer;
}

// Cadangan bila jalur langsung ditolak IP server (cek bot / batas
// ~1 MiB tanpa token): downloader publik tanpa key yang mengembalikan
// MP3 utuh. Link unduhannya kedaluwarsa cepat, jadi buffer langsung
// diambil dan diverifikasi (ukuran cocok, magic MP3, maks 25 MB /
// 15 menit) sebelum mengaku full. Nama sumber tidak ditampilkan ke
// pemakai; audio tetap disajikan dari proxy Revinza.
const FALLBACK_DOWNLOADER = 'https://ytdl-neww.vercel.app/api/v2/ytmp3';

async function audioFallback(videoId) {
  const watch = `https://www.youtube.com/watch?v=${videoId}`;
  const res = await ambil(
    `${FALLBACK_DOWNLOADER}?url=${encodeURIComponent(watch)}&quality=128`,
    { headers: { Accept: 'application/json' } }, 90000);
  if (!res.ok) throw gagal503('Audio full lagu ini ditolak sumbernya saat ini. Coba lagi sebentar atau pakai preview.');
  let j;
  try { j = await res.json(); } catch { j = null; }
  const durasi = Number(j?.durationSeconds) || null;
  if (!j?.success || !j.downloadUrl || (durasi && durasi > MAX_DURATION_SECONDS)) {
    throw gagal503('Audio full lagu ini ditolak sumbernya saat ini. Coba lagi sebentar atau pakai preview.');
  }
  const audioRes = await ambil(j.downloadUrl, {}, 120000);
  if (!audioRes.ok) throw gagal503('Audio full lagu ini ditolak sumbernya saat ini. Coba lagi sebentar atau pakai preview.');
  let buffer;
  try { buffer = Buffer.from(await audioRes.arrayBuffer()); }
  catch { throw gagal503('Audio full lagu ini ditolak sumbernya saat ini. Coba lagi sebentar atau pakai preview.'); }
  const ukuranDijanjikan = Number(j.filesizeBytes) || null;
  const magicMp3 = buffer.length > 3
    && ((buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)
      || buffer.subarray(0, 3).toString('latin1') === 'ID3');
  if (!buffer.length || buffer.length > MAX_BYTES || !magicMp3
    || (ukuranDijanjikan && buffer.length !== ukuranDijanjikan)) {
    throw gagal503('Audio full lagu ini tidak terunduh utuh dari sumbernya. Coba lagi sebentar.');
  }
  return {
    buffer,
    mime: 'audio/mpeg',
    title: j.title || 'lagu',
    durationSeconds: durasi,
    bitrate: 128000,
    at: Date.now(),
  };
}

// Cadangan kedua: instance publik yang mem-proxy stream audio asli
// (m4a itag 140). Buffer diverifikasi magic ftyp + ukuran wajar.
async function audioFallbackProxy(videoId) {
  const res = await ambil(
    `https://yt.chocolatemoo53.com/latest_version?id=${videoId}&itag=140&local=true`,
    { headers: { 'User-Agent': 'RevinzaAPI/2.3' } }, 90000);
  if (!res.ok) throw gagal503('Audio full lagu ini ditolak sumbernya saat ini. Coba lagi sebentar atau pakai preview.');
  let buffer;
  try { buffer = Buffer.from(await res.arrayBuffer()); }
  catch { throw gagal503('Audio full lagu ini ditolak sumbernya saat ini. Coba lagi sebentar atau pakai preview.'); }
  if (buffer.length < 100 * 1024 || buffer.length > MAX_BYTES
    || buffer.subarray(4, 8).toString('latin1') !== 'ftyp') {
    throw gagal503('Audio full lagu ini tidak terunduh utuh dari sumbernya. Coba lagi sebentar.');
  }
  return { buffer, mime: 'audio/mp4', title: 'lagu', bitrate: 128000, at: Date.now() };
}

async function audioCadangan(videoId) {
  try { return await audioFallback(videoId); }
  catch (e) {
    console.error('[playLagu] cadangan pertama gagal, coba cadangan kedua:', e.message);
    return audioFallbackProxy(videoId);
  }
}

async function audioUtuh(videoId, info) {
  const cached = cacheAudio.get(videoId);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached;
  let entry;
  try {
    if (!info?.format?.url) throw gagal503('Stream audio full tidak tersedia untuk lagu ini saat ini.');
    const buffer = await downloadFull(info.format);
    entry = {
      buffer,
      mime: String(info.format.mimeType || 'audio/mp4').split(';')[0],
      title: info.details.title || 'lagu',
      bitrate: info.format.bitrate || null,
      at: Date.now(),
    };
  } catch (e) {
    console.error('[playLagu] jalur langsung gagal, coba cadangan:', e.message);
    entry = await audioCadangan(videoId);
    if (!entry.title || entry.title === 'lagu') entry.title = info.details.title || 'lagu';
  }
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
        let info;
        try { info = await playerInfo(c.id); }
        catch { info = { details: {}, format: {} }; } // finish() coba cadangan
        found = c; videoId = c.id;
        return await finish(req, raw, found, videoId, info);
      } catch (e) { lastErr = e; }
    }
    throw lastErr || gagal503('Lagu tidak ditemukan.');
  }

  let info;
  try {
    info = await playerInfo(videoId);
  } catch (e) {
    // Player ditolak IP server: tetap coba cadangan, metadata seperlunya
    // diambil dari hasil cadangan di finish().
    console.error('[playLagu] player gagal, coba cadangan:', e.message);
    info = { details: {}, format: {} };
  }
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
  const mime = entry.mime || String(format.mimeType || 'audio/mp4').split(';')[0];
  return {
    title: details.title || found?.title || entry.title || raw,
    artist: details.author || found?.channel || null,
    channel: details.author || found?.channel || null,
    durationSeconds: durationSeconds || entry.durationSeconds || null,
    duration: found?.duration || null,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    cover: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    // Audio FULL lewat proxy Revinza (bertanda tangan, berlaku 2 jam).
    audio: audioUrl,
    audioUrl,
    mimeType: mime,
    bitrate: entry.bitrate || format.bitrate || null,
    sizeBytes: entry.buffer.length,
    full: true,
    note: 'Audio full, bukan preview 30 detik. Link audio berlaku 2 jam.',
  };
}

// Stream proxy: sajikan buffer yang sudah terverifikasi utuh, dengan
// Content-Length, Accept-Ranges, Range, dan HEAD yang benar supaya
// Baileys/browser tidak gagal fetch stream.
function serveBuffer(entry, ext, req, res) {
  const { buffer, mime, title } = entry;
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

async function streamAudio(videoId, req, res) {
  const cached = cacheAudio.get(videoId);
  let entry = cached && Date.now() - cached.at < CACHE_TTL_MS ? cached : null;
  if (!entry) {
    let info;
    try { info = await playerInfo(videoId); }
    catch { info = { details: {}, format: {} }; }
    entry = await audioUtuh(videoId, info);
  }
  const ext = entry.mime.includes('webm') ? 'webm' : entry.mime.includes('mpeg') ? 'mp3' : 'm4a';
  return serveBuffer(entry, ext, req, res);
}

// Cadangan bila format muxed ditolak sumbernya: stream adaptif
// video-only (mp4) + audio-only diunduh chunked (jalur ini terbukti
// jalan seperti audio), lalu digabung jadi MP4 pakai ffmpeg server
// bila tersedia. Tanpa ffmpeg, error muxed asli yang dibalas jujur.
function pilihFormatAdaptif(j, quality) {
  const adaptive = j?.streamingData?.adaptiveFormats || [];
  const videos = adaptive
    .filter((f) => f.url && String(f.mimeType || '').startsWith('video/mp4'))
    .filter((f) => Number(f.height) > 0 && Number(f.height) <= quality)
    .filter((f) => !f.contentLength || Number(f.contentLength) <= MAX_BYTES - 4 * 1024 * 1024)
    .sort((a, b) => {
      const avc = (f) => (String(f.mimeType).includes('avc1') ? 1 : 0);
      if (Number(b.height) !== Number(a.height)) return Number(b.height) - Number(a.height);
      return avc(b) - avc(a);
    });
  // Utamakan avc1 (kompatibel WhatsApp) pada tinggi tertinggi yang muat.
  const video = videos.find((f) => String(f.mimeType).includes('avc1')) || videos[0] || null;
  const audios = adaptive
    .filter((f) => f.url && String(f.mimeType || '').startsWith('audio/'))
    .filter((f) => !f.contentLength || Number(f.contentLength) <= MAX_BYTES)
    .sort((a, b) => {
      const mp4 = (f) => (String(f.mimeType).includes('mp4') ? 1 : 0);
      if (mp4(b) !== mp4(a)) return mp4(b) - mp4(a);
      return Math.min(Number(b.bitrate || 0), 192000) - Math.min(Number(a.bitrate || 0), 192000);
    });
  if (!video || !audios.length) return null;
  const tersedia = [...new Set(adaptive
    .filter((f) => f.url && String(f.mimeType || '').startsWith('video/mp4') && Number(f.height) > 0)
    .map((f) => Number(f.height)))].sort((a, b) => a - b);
  return { details: j.videoDetails || {}, video, audio: audios[0], availableQualities: tersedia };
}

async function playerAdaptiveCandidates(videoId, quality) {
  const out = [];
  let lastErr = null;
  for (const client of PLAYER_CLIENTS) {
    try {
      const j = await playerRaw(videoId, client);
      const picked = pilihFormatAdaptif(j, quality);
      if (picked) out.push(picked);
    } catch (e) { lastErr = e; }
  }
  if (!out.length) {
    throw lastErr || gagal503('Format video tidak tersedia untuk video ini saat ini.');
  }
  return out;
}

function muxFfmpeg(videoBuffer, audioBuffer) {
  return new Promise((resolve, reject) => {
    let dir;
    try { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'revinza-yt-')); }
    catch { return reject(gagal503('Server tidak bisa membuat file sementara untuk menggabung video.')); }
    const vFile = path.join(dir, 'video.mp4');
    const aFile = path.join(dir, 'audio.m4a');
    const outFile = path.join(dir, 'out.mp4');
    const cleanup = () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* abaikan */ } };
    try {
      fs.writeFileSync(vFile, videoBuffer);
      fs.writeFileSync(aFile, audioBuffer);
    } catch {
      cleanup();
      return reject(gagal503('Server tidak bisa menulis file sementara untuk menggabung video.'));
    }
    let proc;
    try {
      proc = spawn(config.ffmpegPath || 'ffmpeg', [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-i', vFile, '-i', aFile,
        '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy',
        '-movflags', '+faststart', '-shortest', outFile,
      ], { stdio: ['ignore', 'ignore', 'pipe'] });
    } catch {
      cleanup();
      return reject(gagal503('ffmpeg tidak tersedia di server ini untuk menggabung video.'));
    }
    let errText = '';
    const timer = setTimeout(() => proc.kill('SIGKILL'), 90000);
    proc.on('error', (e) => {
      clearTimeout(timer); cleanup();
      reject(gagal503(e.code === 'ENOENT'
        ? 'ffmpeg tidak tersedia di server ini untuk menggabung video.'
        : `Gagal menggabung video: ${e.message}`));
    });
    proc.stderr.on('data', (c) => { errText = (errText + c.toString()).slice(-2000); });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        cleanup();
        return reject(gagal503(`Gagal menggabung video${errText ? `: ${errText.split('\n').filter(Boolean).pop()}` : ''}.`));
      }
      let out;
      try { out = fs.readFileSync(outFile); } catch { out = null; }
      cleanup();
      if (!out || !out.length) return reject(gagal503('Hasil gabungan video kosong.'));
      if (out.length > MAX_BYTES) return reject(gagal503('File videonya kegedean (maks 25 MB).'));
      return resolve(out);
    });
    return undefined;
  });
}

/* ---------------- Video MP4 (ytdownload) ---------------- */
const cacheVideo = new Map(); // `${videoId}:${height}` -> entry

async function videoUtuh(videoId, info, requestedQuality) {
  const height = Number(info.format.height) || 0;
  const key = `${videoId}:${requestedQuality || height}`;
  const cached = cacheVideo.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached;
  const buffer = await downloadFull(info.format, 'video');
  const entry = {
    buffer,
    mime: String(info.format.mimeType || 'video/mp4').split(';')[0],
    title: info.details.title || 'video',
    height,
    at: Date.now(),
  };
  cacheVideo.set(key, entry);
  while (cacheVideo.size > 3) cacheVideo.delete(cacheVideo.keys().next().value);
  return entry;
}

async function videoUtuhCandidates(videoId, quality) {
  let lastErr = null;
  try {
    for (const info of await playerVideoCandidates(videoId, quality)) {
      try { return await videoUtuh(videoId, info, quality); }
      catch (e) { lastErr = e; }
    }
  } catch (e) { lastErr = e; }
  // Cadangan adaptif + mux ffmpeg, sama seperti endpoint utama.
  for (const picked of await playerAdaptiveCandidates(videoId, quality)) {
    try {
      const videoBuffer = await downloadFull(picked.video, 'video', { skipFullGet: true });
      const audioBuffer = await downloadFull(picked.audio, 'audio');
      const buffer = await muxFfmpeg(videoBuffer, audioBuffer);
      const entry = {
        buffer, mime: 'video/mp4', title: picked.details.title || 'video',
        height: Number(picked.video.height) || 0, at: Date.now(),
      };
      cacheVideo.set(`${videoId}:${quality}`, entry);
      return entry;
    } catch (e) { lastErr = e; }
  }
  throw lastErr || gagal503('Video tidak bisa diambil saat ini. Coba lagi sebentar.');
}

// GET /download/ytdownload?url=<link youtube>&quality=360|480|720
// (q=judul juga diterima: kandidat pertama yang bisa diambil).
// Sama seperti audio: file diverifikasi terunduh utuh dulu (maks
// 15 menit / 25 MB) baru link stream bertanda tangan diberikan.
async function playVideo(req, input, qualityInput) {
  const quality = Number.parseInt(qualityInput, 10);
  if (!VIDEO_QUALITIES.includes(quality)) {
    const e = new Error('isi parameter quality: 360, 480, atau 720. Contoh: ?url=https://youtu.be/dQw4w9WgXcQ&quality=360');
    e.statusCode = 400;
    throw e;
  }
  const raw = String(input || '').trim();
  if (!raw) {
    const e = new Error('isi parameter url, contoh: ?url=https://youtu.be/dQw4w9WgXcQ&quality=360');
    e.statusCode = 400;
    throw e;
  }
  if (/^https?:\/\//i.test(raw)) {
    let videoId = null;
    try { videoId = youtubeVideoId(new URL(raw)); } catch { videoId = null; }
    if (!videoId) {
      const e = new Error('Link bukan video YouTube yang valid. Contoh: ?url=https://youtu.be/dQw4w9WgXcQ&quality=360');
      e.statusCode = 400;
      throw e;
    }
    return finishVideo(req, raw, null, videoId, quality, await playerVideoCandidates(videoId, quality));
  }
  const hasil = await searchService.youtubeSearch(raw, 8);
  const kandidat = hasil.results.filter((r) => {
    const d = parseDuration(r.duration);
    return d === null || (d >= 1 && d <= MAX_DURATION_SECONDS);
  });
  let lastErr = null;
  for (const c of (kandidat.length ? kandidat : hasil.results).slice(0, 3)) {
    try {
      const info = await playerVideoCandidates(c.id, quality);
      return await finishVideo(req, raw, c, c.id, quality, info);
    } catch (e) { lastErr = e; }
  }
  throw lastErr || gagal503('Video tidak ditemukan.');
}

async function finishVideo(req, raw, found, videoId, quality, infoOrList) {
  const candidates = Array.isArray(infoOrList) ? infoOrList : [infoOrList];
  let lastErr = null;
  const muxedHeight = Math.max(0, ...candidates.map((c) => Number(c.format.height) || 0));
  // Muxed umumnya cuma 360p. Kalau yang diminta lebih tinggi, jalur
  // adaptif + mux ffmpeg didahulukan supaya kualitasnya nyata;
  // muxed tetap jadi cadangan. Kalau muxed sudah sesuai, muxed dulu.
  if (muxedHeight < quality) {
    try {
      return await finishVideoAdaptif(req, raw, found, videoId, quality);
    } catch (e) {
      if (/kepanjangan/.test(e.message)) throw e;
      console.error('[playVideo] adaptif gagal, coba muxed:', e.message);
    }
  }
  for (const info of candidates) {
    try { return await finishVideoOnce(req, raw, found, videoId, quality, info); }
    catch (e) {
      lastErr = e;
      if (/kepanjangan/.test(e.message)) throw e;
    }
  }
  if (muxedHeight >= quality) {
    try {
      return await finishVideoAdaptif(req, raw, found, videoId, quality);
    } catch (e) {
      if (/kepanjangan/.test(e.message)) throw e;
      console.error('[playVideo] cadangan adaptif gagal:', e.message);
    }
  }
  throw lastErr || gagal503('Video tidak bisa diambil saat ini. Coba lagi sebentar.');
}

async function finishVideoAdaptif(req, raw, found, videoId, quality) {
  let lastErr = null;
  for (const picked of await playerAdaptiveCandidates(videoId, quality)) {
    try {
      const durationSeconds = Number(picked.details.lengthSeconds)
        || parseDuration(found?.duration) || null;
      if (durationSeconds && durationSeconds > MAX_DURATION_SECONDS) {
        throw gagal503('Videonya kepanjangan (maks 15 menit). Coba video yang lebih pendek.');
      }
      const videoBuffer = await downloadFull(picked.video, 'video', { skipFullGet: true });
      const audioBuffer = await downloadFull(picked.audio, 'audio');
      const buffer = await muxFfmpeg(videoBuffer, audioBuffer);
      const entry = {
        buffer, mime: 'video/mp4',
        title: picked.details.title || 'video',
        height: Number(picked.video.height) || 0,
        at: Date.now(),
      };
      cacheVideo.set(`${videoId}:${quality}`, entry);
      while (cacheVideo.size > 3) cacheVideo.delete(cacheVideo.keys().next().value);
      const info = {
        details: picked.details,
        format: picked.video,
        availableQualities: picked.availableQualities,
      };
      return buildVideoResult(req, raw, found, videoId, quality, info, entry, 'adaptive-ffmpeg-mux');
    } catch (e) {
      lastErr = e;
      if (/kepanjangan/.test(e.message)) throw e;
    }
  }
  throw lastErr || gagal503('Video tidak bisa diambil saat ini. Coba lagi sebentar.');
}

async function finishVideoOnce(req, raw, found, videoId, quality, info) {
  const { details } = info;
  const durationSeconds = Number(details.lengthSeconds) || parseDuration(found?.duration) || null;
  if (durationSeconds && durationSeconds > MAX_DURATION_SECONDS) {
    throw gagal503('Videonya kepanjangan (maks 15 menit). Coba video yang lebih pendek.');
  }
  const entry = await videoUtuh(videoId, info, quality);
  return buildVideoResult(req, raw, found, videoId, quality, info, entry, 'muxed');
}

function buildVideoResult(req, raw, found, videoId, quality, info, entry, method) {
  const { details, format } = info;
  const durationSeconds = Number(details.lengthSeconds) || parseDuration(found?.duration) || null;
  const actualQuality = Number(format.height) || null;
  const exp = Math.floor(Date.now() / 1000) + SIGN_TTL_SECONDS;
  const videoUrl = `${baseUrl(req)}/api/download/ytdownload/video?id=${videoId}&quality=${quality}&exp=${exp}&sig=${signVideo(videoId, quality, exp)}`;
  const methodNote = method === 'adaptive-ffmpeg-mux'
    ? 'Format muxed ditolak sumbernya, jadi video+audio adaptif digabung di server (ffmpeg). '
    : '';
  return {
    title: details.title || found?.title || raw,
    channel: details.author || found?.channel || null,
    author: details.author || found?.channel || null,
    durationSeconds,
    duration: found?.duration || null,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    cover: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    // Video MP4 utuh lewat proxy Revinza (bertanda tangan, berlaku 2 jam).
    video: videoUrl,
    videoUrl,
    download: videoUrl,
    format: 'mp4',
    method,
    mimeType: entry.mime,
    quality: actualQuality ? `${actualQuality}p` : null,
    requestedQuality: `${quality}p`,
    actualQuality: actualQuality ? `${actualQuality}p` : null,
    availableQualities: (info.availableQualities || []).map((h) => `${h}p`),
    width: Number(format.width) || null,
    height: actualQuality,
    bitrate: format.bitrate || null,
    sizeBytes: entry.buffer.length,
    full: true,
    note: methodNote + (actualQuality && actualQuality !== quality
      ? `Kualitas ${quality}p tidak tersedia/muat dari sumber untuk video ini, diberikan ${actualQuality}p apa adanya. Link video berlaku 2 jam, maks 15 menit / 25 MB.`
      : 'Video MP4 utuh (audio+video). Link video berlaku 2 jam, maks 15 menit / 25 MB.'),
  };
}

async function streamVideo(videoId, quality, req, res) {
  const q = Number(quality);
  // Cache dicari per tinggi asli; kalau belum ada, ambil ulang dari sumber.
  const cached = cacheVideo.get(`${videoId}:${q}`);
  const entry = cached && Date.now() - cached.at < CACHE_TTL_MS
    ? cached
    : await videoUtuhCandidates(videoId, q);
  return serveBuffer(entry, 'mp4', req, res);
}

module.exports = {
  playLagu, streamAudio, verifySign,
  playVideo, streamVideo, verifySignVideo, VIDEO_QUALITIES,
  parseDuration, MAX_DURATION_SECONDS, MAX_BYTES,
  _playerVideoCandidates: playerVideoCandidates,
  _audioFallback: audioFallback,
};
