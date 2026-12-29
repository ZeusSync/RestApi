'use strict';
// Controller Download/Search tahap 2. Dua bentuk respons:
// legacy /api/* -> { status, creator, result }
// v1 /api/v1/*  -> { success, creator, message, data }

const downloadService = require('../services/downloadService');
const searchService = require('../services/searchService');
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
      if (legacy) return sendLegacyError(res, badParam ? 400 : 422, e.message);
      throw new ApiError(badParam ? 400 : 422, e.message, badParam ? 'BAD_REQUEST' : 'UPSTREAM_FAILED');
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
const youtube = (legacy) => wrap(legacy, 'Hasil download YouTube',
  (req) => downloadService.youtubeDownload(needUrl(req, '?url=https://youtu.be/dQw4w9WgXcQ')));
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
const searchTiktok = (legacy) => wrap(legacy, 'Hasil pencarian TikTok',
  (req) => searchService.tiktokSearch(needQuery(req, '?q=kucing lucu'), req.query.limit));

module.exports = {
  legacy: {
    tiktok: tiktok(true), youtube: youtube(true), media: media(true),
    searchYoutube: searchYoutube(true), searchLagu: searchLagu(true),
    searchLirik: searchLirik(true), searchWikipedia: searchWikipedia(true),
    searchTiktok: searchTiktok(true),
  },
  v1: {
    tiktok: tiktok(false), youtube: youtube(false), media: media(false),
    searchYoutube: searchYoutube(false), searchLagu: searchLagu(false),
    searchLirik: searchLirik(false), searchWikipedia: searchWikipedia(false),
    searchTiktok: searchTiktok(false),
  },
};
