'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');
const config = require('../../config/env');
const { requireApiKey } = require('../../middleware/apiKey');
const { apiLimiter } = require('../../middleware/rateLimit');
const { sendSuccess } = require('../../utils/response');
const itemsRouter = require('./items');
const { scrapeUrl } = require('../../services/scraperService');
const media = require('../../controllers/mediaController').v1;
const extra = require('../../controllers/extraController').v1;
const asyncHandler = require('../../utils/asyncHandler');
const ApiError = require('../../utils/ApiError');
const parityRouter = require('../parity');
const pkg = require('../../../package.json');

const router = express.Router();

router.use(apiLimiter);

// Publik: cek server hidup (untuk monitoring / health check VPS).
router.get('/health', (req, res) => {
  const data = {
    status: 'ok',
    version: pkg.version,
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  };
  return res.json({
    status: true, success: true, creator: config.creator,
    message: 'Server berjalan', data, result: data,
  });
});

// Publik: spesifikasi OpenAPI 3.0 (docs/openapi.json).
router.get('/openapi.json', (req, res) => {
  const file = path.join(config.rootDir, 'docs', 'openapi.json');
  res.type('application/json').send(fs.readFileSync(file, 'utf8'));
});

// Di bawah ini wajib API key.
router.use(requireApiKey);

router.get('/', (req, res) => sendSuccess(res, 200, 'Revinza API v1', {
  version: '1',
  endpoints: [
    'GET    /api/v1/health',
    'GET    /api/v1/items',
    'POST   /api/v1/items',
    'GET    /api/v1/items/:id',
    'PUT    /api/v1/items/:id',
    'PATCH  /api/v1/items/:id',
    'DELETE /api/v1/items/:id',
    'GET    /api/v1/scrape?url=',
    'GET    /api/v1/download/tiktok?url=',
    'GET    /api/v1/download/youtube?url=',
    'GET    /api/v1/download/media?url=',
    'GET    /api/v1/download/lagu?q=',
    'GET    /api/v1/search/youtube?q=',
    'GET    /api/v1/search/lagu?q=',
    'GET    /api/v1/search/lirik?q=',
    'GET    /api/v1/search/wikipedia?q=',
    'GET    /api/v1/search/tiktok?q=',
    'GET    /api/v1/openapi.json',
  ],
  docs: '/ (halaman dokumentasi) dan README.md',
}));

router.get('/scrape', asyncHandler(async (req, res) => {
  const url = req.query.url || req.query.q || '';
  if (!url) throw ApiError.badRequest('isi parameter url, contoh: /api/v1/scrape?url=https://example.com');
  try { return sendSuccess(res, 200, 'Hasil scrape', await scrapeUrl(url)); }
  catch (e) { throw new ApiError(422, e.message, 'SCRAPE_FAILED'); }
}));

// Parity: endpoint baru + alias, bentuk respons v1. Auth+kuota+limiter
// v1 di atas sudah jalan, jadi auth parity dilewati (kuota tidak dobel).
// Dipasang sebelum route tahap 2/3 di bawah: yang sama dijawab handler
// yang sama, spotify search & roblox kaya dapat perilaku barunya.
router.use((req, res, next) => {
  req.parityFormat = 'v1';
  req.paritySkipAuth = true;
  next();
}, parityRouter);

// Tahap 2: Download + Search.
router.get('/download/tiktok', media.tiktok);
router.get('/download/youtube', media.youtube);
router.get('/download/media', media.media);
router.get('/download/lagu', media.playLagu);
router.get('/play', media.playLagu);
router.get('/search/youtube', media.searchYoutube);
router.get('/search/lagu', media.searchLagu);
router.get('/search/lirik', media.searchLirik);
router.get('/search/wikipedia', media.searchWikipedia);
router.get('/search/tiktok', media.searchTiktok);

// Tahap 3: Canvas + Stalker + Tools + AI Image.
router.get('/canvas/quote', extra.canvasQuote);
router.get('/canvas/profile', extra.canvasProfile);
router.get('/canvas/welcome', extra.canvasWelcome);
router.get('/canvas/lyric', extra.canvasLyric);
router.get('/canvas/nowplaying', extra.canvasNowPlaying);
router.get('/canvas/fakecall', extra.canvasFakeCall);
router.get('/stalker/github', extra.stalkGithub);
router.get('/stalker/roblox', extra.stalkRoblox);
router.get('/stalker/telegram', extra.stalkTelegram);
router.get('/stalker/tiktok', extra.stalkTiktok);
router.get('/tools/base64', extra.toolsBase64);
router.get('/tools/hash', extra.toolsHash);
router.get('/tools/uuid', extra.toolsUuid);
router.get('/tools/password', extra.toolsPassword);
router.get('/tools/qrcode', extra.toolsQrcode);
router.get('/tools/whois', extra.toolsWhois);
router.post('/tools/shortlink', extra.shortlinkCreate);
router.get('/tools/shortlink', extra.shortlinkStats);
router.get('/ai/image', extra.aiImage);
router.get('/search/deezer', extra.searchDeezer);
router.get('/search/spotify', extra.spotifyInfo);
router.get('/download/instagram', extra.downloadInstagram);

router.use('/items', itemsRouter);

module.exports = router;
