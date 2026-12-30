'use strict';
// Controller parity: endpoint tambahan + alias root untuk endpoint lama.
// Format respons mengikuti tempat router dipasang:
// - root (/) dan /api  -> legacy { status, creator, result }
// - /api/v1            -> { success, creator, message, data }
//   (ditandai req.parityFormat='v1' oleh routes/v1/index.js)

const svc = require('../services/parityService');
const playService = require('../services/playService');
const media = require('./mediaController');
const extra = require('./extraController');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const { sendSuccess, sendLegacy, sendLegacyError } = require('../utils/response');
const { requireApiKeyLegacy } = require('../middleware/apiKey');
const { legacyLimiter } = require('../middleware/rateLimit');

// Auth API key + kuota + rate limit sama seperti endpoint legacy.
// Di /api/v1 auth+limiter sudah jalan di router v1, jadi dilewati
// supaya kuota tidak kepotong dua kali.
function parityAuth(req, res, next) {
  if (req.paritySkipAuth) return next();
  return requireApiKeyLegacy(req, res, (err) => {
    if (err) return next(err);
    return legacyLimiter(req, res, next);
  });
}

function paramsOf(req) {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const params = { ...req.query, ...body, ...(req.parityFields || {}) };
  const mailToken = req.get('x-tempmail-token');
  if (mailToken && !params.token) params.token = mailToken;
  return params;
}
function fileOf(req, names = ['file', 'image', 'photo', 'foto', 'gambar']) {
  const files = req.parityFiles || {};
  for (const name of names) if (files[name]) return files[name];
  return files._first || null;
}

function sendError(req, res, status, message) {
  if (req.parityFormat === 'v1') {
    return res.status(status).json({
      success: false, creator: 'Revinza', message,
      error: { code: status === 400 ? 'BAD_REQUEST' : status === 404 ? 'NOT_FOUND' : status === 413 ? 'PAYLOAD_TOO_LARGE' : 'UPSTREAM_FAILED' },
    });
  }
  return sendLegacyError(res, status, message);
}

function wrap(message, run) {
  return asyncHandler(async (req, res) => {
    try {
      const data = await run(req, paramsOf(req));
      const format = String(paramsOf(req).format || '').toLowerCase();
      if (data && data.format === 'svg' && format === 'svg' && typeof data.image === 'string'
        && data.image.startsWith('data:image/svg+xml;base64,')) {
        const svg = Buffer.from(data.image.split(',')[1], 'base64');
        return res.type('image/svg+xml').send(svg);
      }
      if (req.parityFormat === 'v1') return sendSuccess(res, 200, message, data);
      return sendLegacy(res, data);
    } catch (e) {
      const badParam = /^(isi parameter|parameter .* kepanjangan|URL tidak valid|Link bukan|Hanya URL|Alamat lokal|custom |domain .* tidak tersedia|File bukan|canvas .* tidak dikenal)/.test(e.message || '');
      const status = e.statusCode || (badParam ? 400 : 422);
      return sendError(req, res, status, e.message);
    }
  });
}

/* Parser multipart/form-data sendiri, terbatas dan aman:
   - total body maks 11 MB (service menegakkan batas per endpoint:
     canvas 3 MB, hd/removebg 10 MB)
   - field teks maks 100 KB per field, maks 32 part
   - file disimpan di memori sebagai Buffer, tidak ditulis ke disk
   - nama field dibersihkan, filename tidak pernah dipakai sebagai path */
const MULTIPART_MAX = 11 * 1024 * 1024;
function parseMultipart(req, res, next) {
  const contentType = String(req.get('content-type') || '');
  if (!/^multipart\/form-data\b/i.test(contentType)) return next();
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  const boundary = boundaryMatch && (boundaryMatch[1] || boundaryMatch[2] || '').trim();
  if (!boundary || boundary.length > 200) {
    return sendError(req, res, 400, 'Upload multipart tidak valid (boundary tidak ada).');
  }
  const chunks = [];
  let total = 0;
  let tooLarge = false;
  req.on('data', (chunk) => {
    total += chunk.length;
    if (total > MULTIPART_MAX) { tooLarge = true; return; }
    chunks.push(chunk);
  });
  req.on('error', () => sendError(req, res, 400, 'Upload gagal dibaca.'));
  req.on('end', () => {
    if (tooLarge) return sendError(req, res, 413, 'Upload kegedean, maks 11 MB.');
    try {
      const body = Buffer.concat(chunks);
      const delimiter = Buffer.from(`--${boundary}`);
      const fields = {};
      const files = {};
      let pos = body.indexOf(delimiter);
      let parts = 0;
      while (pos !== -1) {
        const partStart = pos + delimiter.length;
        // Penutup akhir: --boundary--
        if (body[partStart] === 0x2d && body[partStart + 1] === 0x2d) break;
        const headerStart = partStart + 2; // lewati CRLF
        const headerEnd = body.indexOf('\r\n\r\n', headerStart);
        if (headerEnd === -1) break;
        const headers = body.subarray(headerStart, headerEnd).toString('utf8');
        const dataStart = headerEnd + 4;
        const nextPos = body.indexOf(delimiter, dataStart);
        if (nextPos === -1) break;
        // Data part berakhir sebelum CRLF + delimiter.
        const dataEnd = nextPos >= 2 && body[nextPos - 2] === 0x0d && body[nextPos - 1] === 0x0a
          ? nextPos - 2 : nextPos;
        const data = body.subarray(dataStart, dataEnd);
        parts += 1;
        if (parts > 32) return sendError(req, res, 400, 'Upload terlalu banyak part (maks 32).');
        const disposition = headers.match(/content-disposition:\s*form-data;([^\r\n]*)/i)?.[1] || '';
        const name = (disposition.match(/name="([^"]+)"/i)?.[1] || '')
          .replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
        const filename = disposition.match(/filename="([^"]*)"/i)?.[1];
        const partType = headers.match(/content-type:\s*([^\r\n;]+)/i)?.[1]?.trim() || null;
        if (name) {
          if (filename !== undefined && filename !== '') {
            const file = {
              buffer: Buffer.from(data),
              filename: String(filename).replace(/[\\/]/g, '_').slice(0, 120),
              mime: partType,
              size: data.length,
            };
            if (!files[name]) files[name] = file;
            if (!files._first) files._first = file;
          } else if (data.length <= 100 * 1024) {
            fields[name] = data.toString('utf8');
          } else {
            return sendError(req, res, 413, `Field ${name} kegedean, maks 100 KB.`);
          }
        }
        pos = nextPos;
      }
      req.parityFields = fields;
      req.parityFiles = files;
      req.body = { ...(req.body && typeof req.body === 'object' ? req.body : {}), ...fields };
      return next();
    } catch {
      return sendError(req, res, 400, 'Upload multipart tidak bisa dibaca.');
    }
  });
  return undefined;
}

// Handler endpoint lama: pilih bentuk legacy/v1 sesuai mount.
const pick = (legacyFn, v1Fn) => (req, res, next) => (
  req.parityFormat === 'v1' ? v1Fn(req, res, next) : legacyFn(req, res, next));

// Stream video bertanda tangan: tanpa API key/kuota, tanda tangan
// HMAC (mengikat id + quality + exp) yang menjaga.
const playVideoStream = asyncHandler(async (req, res) => {
  const { id, quality, exp, sig } = req.query;
  if (!playService.verifySignVideo(id, quality, exp, sig)) {
    return sendLegacyError(res, 403, 'Link video tidak valid/kedaluwarsa, minta lagi lewat /download/ytdownload?url=...&quality=360');
  }
  try { return await playService.streamVideo(id, quality, req, res); }
  catch (e) {
    if (res.headersSent) return undefined;
    return sendLegacyError(res, e.statusCode || 503, e.message);
  }
});

const canvasHandler = (kind) => wrap(`Canvas ${kind}`, (req, params) => (
  svc.canvasParity(kind, params, req.parityFiles || {})));
const canvasJobHandler = (kind) => wrap(`Status canvas ${kind}`, (req) => (
  svc.canvasJobStatus(kind, req.params.id)));

const handlers = {
  // Alias endpoint lama (handler yang sama persis).
  downloadTiktok: pick(media.legacy.tiktok, media.v1.tiktok),
  downloadYoutube: pick(media.legacy.youtube, media.v1.youtube),
  downloadMedia: pick(media.legacy.media, media.v1.media),
  downloadLagu: pick(media.legacy.playLagu, media.v1.playLagu),
  downloadInstagram: pick(extra.legacy.downloadInstagram, extra.v1.downloadInstagram),
  searchYoutube: pick(media.legacy.searchYoutube, media.v1.searchYoutube),
  searchLagu: pick(media.legacy.searchLagu, media.v1.searchLagu),
  searchLirik: pick(media.legacy.searchLirik, media.v1.searchLirik),
  searchWikipedia: pick(media.legacy.searchWikipedia, media.v1.searchWikipedia),
  searchTiktok: pick(media.legacy.searchTiktok, media.v1.searchTiktok),
  searchDeezer: pick(extra.legacy.searchDeezer, extra.v1.searchDeezer),
  canvasQuote: pick(extra.legacy.canvasQuote, extra.v1.canvasQuote),
  canvasProfile: pick(extra.legacy.canvasProfile, extra.v1.canvasProfile),
  canvasWelcome: pick(extra.legacy.canvasWelcome, extra.v1.canvasWelcome),
  canvasLyric: pick(extra.legacy.canvasLyric, extra.v1.canvasLyric),
  canvasNowPlaying: pick(extra.legacy.canvasNowPlaying, extra.v1.canvasNowPlaying),
  canvasFakeCall: pick(extra.legacy.canvasFakeCall, extra.v1.canvasFakeCall),
  stalkGithub: pick(extra.legacy.stalkGithub, extra.v1.stalkGithub),
  stalkTelegram: pick(extra.legacy.stalkTelegram, extra.v1.stalkTelegram),
  stalkTiktok: pick(extra.legacy.stalkTiktok, extra.v1.stalkTiktok),
  toolsBase64: pick(extra.legacy.toolsBase64, extra.v1.toolsBase64),
  toolsHash: pick(extra.legacy.toolsHash, extra.v1.toolsHash),
  toolsUuid: pick(extra.legacy.toolsUuid, extra.v1.toolsUuid),
  toolsPassword: pick(extra.legacy.toolsPassword, extra.v1.toolsPassword),
  toolsQrcode: pick(extra.legacy.toolsQrcode, extra.v1.toolsQrcode),
  toolsWhois: pick(extra.legacy.toolsWhois, extra.v1.toolsWhois),
  shortlinkCreate: pick(extra.legacy.shortlinkCreate, extra.v1.shortlinkCreate),
  shortlinkStats: pick(extra.legacy.shortlinkStats, extra.v1.shortlinkStats),
  aiImage: pick(extra.legacy.aiImage, extra.v1.aiImage),
  playAudioStream: media.legacy.playAudio,
  playVideoStream,

  // Endpoint baru.
  downloadYtDownload: wrap('Hasil download YouTube MP4', (req, params) => svc.downloadYtDownload(req, params)),
  downloadYtMusik: wrap('Hasil download YouTube audio', (req, params) => svc.downloadYtMusik(req, params)),
  searchSpotify: wrap('Hasil pencarian Spotify', (req, params) => svc.searchSpotify(params)),
  searchTemplateviral: wrap('Hasil pencarian TemplateViral', (req, params) => svc.searchTemplateviral(params)),
  searchAuralys: wrap('Hasil pencarian Auralys', (req, params) => svc.searchAuralys(params)),
  searchPinterest: wrap('Hasil pencarian Pinterest', (req, params) => svc.searchPinterest(params)),
  toolsAmfinder: wrap('Hasil AMFinder', (req, params) => svc.toolsAmfinder(params)),
  toolsTempmail: wrap('Tempmail', (req, params) => svc.toolsTempmail(params)),
  toolsHd: wrap('Hasil HD', (req, params) => svc.toolsHd(params, fileOf(req))),
  toolsRemovebg: wrap('Hasil RemoveBG', (req, params) => svc.toolsRemovebg(params, fileOf(req))),
  stalkRoblox: wrap('Profil Roblox', (req, params) => svc.stalkRobloxRich(
    params.username || params.id || params.q)),
  stalkX: wrap('Profil X', (req, params) => svc.stalkX(params)),
  stalkThreads: wrap('Profil Threads', (req, params) => svc.stalkThreads(params)),
  stalkInstagram: wrap('Profil Instagram', (req, params) => svc.stalkInstagram(params)),
  stalkFF: wrap('Profil Free Fire', (req, params) => svc.stalkFF(params)),
  stalkML: wrap('Profil Mobile Legends', (req, params) => svc.stalkML(params)),
  canvas: canvasHandler,
  canvasJob: canvasJobHandler,
};

module.exports = { handlers, parityAuth, parseMultipart, paramsOf };
