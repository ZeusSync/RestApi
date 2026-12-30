'use strict';

const express = require('express');
const controller = require('../controllers/legacyController');
const media = require('../controllers/mediaController').legacy;
const extra = require('../controllers/extraController').legacy;
const { requireApiKeyLegacy } = require('../middleware/apiKey');
const { legacyLimiter } = require('../middleware/rateLimit');
const parityRouter = require('./parity');

// Endpoint versi 1, dipertahankan apa adanya.
const router = express.Router();

// Stream audio bertanda tangan: tanpa API key/kuota, tanda tangan HMAC yang menjaga.
router.get('/download/lagu/audio', media.playAudio);

// Parity: alias + endpoint baru (download/search/tools/canvas/stalker/ai).
// Auth+kuota+limiter dipasang per route di dalam router parity, jadi
// dipasang sebelum auth global di bawah supaya kuota tidak dobel.
// Route lama di bawah tetap ada; yang sama persis dijawab handler yang
// sama lewat parity, spotify/roblox dapat perilaku barunya dari sana.
router.use(parityRouter);

router.use(requireApiKeyLegacy, legacyLimiter);

router.get('/maknalagu', controller.maknalagu);
router.get('/kacaurus', controller.kacaurus);
router.get('/ai', controller.ai);
router.get('/tts', controller.tts);
router.get('/dangerline', controller.dangerline);
router.get('/dongengline', controller.dangerline); // alias nama di docs
router.get('/scrape', controller.scrape);

// Tahap 2: Download + Search (API key + kuota + rate limit sama).
router.get('/download/tiktok', media.tiktok);
router.get('/download/youtube', media.youtube);
router.get('/download/media', media.media);
router.get('/download/lagu', media.playLagu);
router.get('/play', media.playLagu); // alias pendek buat bot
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

module.exports = router;
