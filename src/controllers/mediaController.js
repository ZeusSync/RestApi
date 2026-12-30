'use strict';
// Controller Download/Search tahap 2. Dua bentuk respons:
// legacy /api/* -> { status, creator, result }
// v1 /api/v1/*  -> { success, creator, message, data }

const downloadService = require('../services/downloadService');
const searchService = require('../services/searchService');
const playService = require('../services/playService');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const { sendSuccess, sendLegacy, sendLegacyError } = require('../utils/response');

function wrap(legacy, message, run, contoh) {
  return asyncHandler(async (req, res) => {
    try {
      const data = await run(req);
      return legacy ? sendLegacy(res, data) : sendSuccess(res, 200, message, data);
    } catch (e) {
      const badParam = /^(isi parameter|parameter q kepanjangan|URL tidak valid|Link bukan|Hanya URL|Alamat lokal)/.test(e.message);
      const status = e.statusCode || (badParam ? 400 : 422);
      if (legacy) return sendLegacyError(res, status, e.message);
      throw new ApiError(status, e.message, badParam ? 'BAD_REQUEST' : 'UPSTREAM_FAILED');
    }
  });
}

function needUrl(req, contoh) {
  const url = String(req.query.url || req.query.q || '').trim();
  if (!url) throw new Error(`isi parameter url, contoh: ${contoh}`);
  return url;
}

function needQuery(req, contoh) {
  const q = String(req.query.q || req.query.query || req.query.text || '').trim();
  if (!q) throw new Error(`isi parameter q, contoh: ${contoh}`);
  if (q.length > 200) throw new Error('parameter q kepanjangan, maks 200 karakter');
  return q;
}

const tiktok = (legacy) => wrap(legacy, 'Hasil download TikTok',
  (req) => downloadService.tiktokDownload(needUrl(req, '?url=https://vm.tiktok.com/xxxxxx/')));
// Download YouTube: metadata + audio FULL (mesin playService yang sama).
// Audio gagal (dibatasi sumber/kepanjangan) tidak menggagalkan metadata:
// audio/audioUrl null + audioError jujur, plugin bisa coba kandidat lain.
async function youtubeDenganAudio(req) {
  const url = needUrl(req, '?url=https://youtu.be/dQw4w9WgXcQ');
  const meta = await downloadService.youtubeDownload(url);
  try {
    const lagu = await playService.playLagu(req, meta.url);
    return {
      ...meta,
      title: lagu.title || meta.title,
      author: lagu.channel || meta.author,
      durationSeconds: lagu.durationSeconds,
      duration: lagu.duration,
      audio: lagu.audio,
      audioUrl: lagu.audioUrl,
      mimeType: lagu.mimeType,
      bitrate: lagu.bitrate,
      sizeBytes: lagu.sizeBytes,
      full: true,
      note: 'Audio full via Revinza API, link audio berlaku 2 jam. Video file tidak disediakan.',
    };
  } catch (e) {
    return {
      ...meta,
      audio: null,
      audioUrl: null,
      full: false,
      audioError: e.message,
      note: 'Metadata ketemu, tapi audio full lagi tidak bisa diambil untuk video ini. Coba video/kandidat lain.',
    };
  }
}
const youtube = (legacy) => wrap(legacy, 'Hasil download YouTube', youtubeDenganAudio);
const media = (legacy) => wrap(legacy, 'Hasil ambil media',
  (req) => downloadService.mediaDownload(needUrl(req, '?url=https://example.com/postingan')));

const searchYoutube = (legacy) => wrap(legacy, 'Hasil pencarian YouTube',
  (req) => searchService.youtubeSearch(needQuery(req, '?q=lofi hip hop'), req.query.limit));
const searchLagu = (legacy) => wrap(legacy, 'Hasil pencarian lagu',
  (req) => searchService.laguSearch(needQuery(req, '?q=danger line'), req.query.limit));
const searchLirik = (legacy) => wrap(legacy, 'Hasil pencarian lirik',
  (req) => searchService.lirikSearch(needQuery(req, '?q=danger line avenged sevenfold'), req.query.limit));
const searchWikipedia = (legacy) => wrap(legacy, 'Hasil pencarian Wikipedia',
  (req) => searchService.wikipediaSearch(needQuery(req, '?q=jakarta'), req.query.limit));
const playLagu = (legacy) => wrap(legacy, 'Lagu full siap diputar',
  (req) => playService.playLagu(req, needQuery(req, '?q=dear god avenged sevenfold')));
// Stream audio proxy bertanda tangan (tanpa API key, tanda tangan yang menjaga).
const playAudio = asyncHandler(async (req, res) => {
  const { id, exp, sig } = req.query;
  if (!playService.verifySign(id, exp, sig)) {
    return sendLegacyError(res, 403, 'Link audio tidak valid/kedaluwarsa, minta lagi lewat /api/download/lagu?q=...');
  }
  try { return await playService.streamAudio(id, req, res); }
  catch (e) {
    if (res.headersSent) return undefined;
    return sendLegacyError(res, e.statusCode || 503, e.message);
  }
});
const searchTiktok = (legacy) => wrap(legacy, 'Hasil pencarian TikTok',
  (req) => searchService.tiktokSearch(needQuery(req, '?q=kucing lucu'), req.query.limit));

module.exports = {
  legacy: {
    tiktok: tiktok(true), youtube: youtube(true), media: media(true),
    searchYoutube: searchYoutube(true), searchLagu: searchLagu(true),
    searchLirik: searchLirik(true), searchWikipedia: searchWikipedia(true),
    searchTiktok: searchTiktok(true), playLagu: playLagu(true), playAudio,
  },
  v1: {
    tiktok: tiktok(false), youtube: youtube(false), media: media(false),
    searchYoutube: searchYoutube(false), searchLagu: searchLagu(false),
    searchLirik: searchLirik(false), searchWikipedia: searchWikipedia(false),
    searchTiktok: searchTiktok(false), playLagu: playLagu(false), playAudio,
  },
};
