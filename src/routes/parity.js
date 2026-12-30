'use strict';
// Router parity: path RELATIF, siap dipasang parent di dua tempat:
//   app.use('/', parityRouter);    // /download/* /search/* dst
//   app.use('/api', parityRouter); // /api/download/* /api/search/* dst
// Router ini juga dipasang dari routes/legacy.js (di /api) dan
// routes/v1/index.js (di /api/v1), jadi endpoint jalan walau parent
// belum memasang mount root; pemasangan ganda aman karena hanya
// handler pertama yang cocok yang menjawab.
//
// Auth API key + kuota + rate limit dipasang PER ROUTE (bukan
// router.use global) supaya mount di '/' tidak menghalangi halaman
// publik lain (/dashboard, /api/docs, dst): path yang tidak dikenal
// router ini diteruskan ke router berikutnya. Pengecualian hanya
// stream bertanda tangan (audio/video), sama seperti endpoint lama.

const express = require('express');
const { handlers, parityAuth, parseMultipart } = require('../controllers/parityController');

const router = express.Router();
const auth = parityAuth;

// Stream bertanda tangan: tanpa API key/kuota.
router.get('/download/lagu/audio', handlers.playAudioStream);
router.get('/download/ytdownload/video', handlers.playVideoStream);
router.get('/download/ytmp4/video', handlers.playVideoStream);

// Helper: GET+POST dengan auth; upload=true menambah parser multipart.
function route(paths, handler, { upload = false } = {}) {
  const list = Array.isArray(paths) ? paths : [paths];
  const middlewares = upload ? [auth, parseMultipart, handler] : [auth, handler];
  for (const path of list) {
    router.get(path, ...middlewares);
    router.post(path, ...middlewares);
  }
}

/* Download */
route('/download/tiktok', handlers.downloadTiktok);
route('/download/youtube', handlers.downloadYoutube);
route('/download/media', handlers.downloadMedia);
route(['/download/lagu', '/download/play'], handlers.downloadLagu);
route('/download/instagram', handlers.downloadInstagram);
route(['/download/ytdownload', '/download/ytmp4'], handlers.downloadYtDownload);
route(['/download/ytmusik', '/download/ytmp3', '/download/ytaudio'], handlers.downloadYtMusik);

/* Search */
route(['/search/youtube', '/search/ytsearch'], handlers.searchYoutube);
route('/search/lagu', handlers.searchLagu);
route('/search/lirik', handlers.searchLirik);
route('/search/wikipedia', handlers.searchWikipedia);
route('/search/tiktok', handlers.searchTiktok);
route('/search/deezer', handlers.searchDeezer);
route('/search/spotify', handlers.searchSpotify);
route('/search/templateviral', handlers.searchTemplateviral);
route('/search/auralys', handlers.searchAuralys);
route('/search/pinterest', handlers.searchPinterest);

/* Tools */
route('/tools/base64', handlers.toolsBase64);
route('/tools/hash', handlers.toolsHash);
route('/tools/uuid', handlers.toolsUuid);
route('/tools/password', handlers.toolsPassword);
route('/tools/qrcode', handlers.toolsQrcode);
route('/tools/whois', handlers.toolsWhois);
route('/tools/amfinder', handlers.toolsAmfinder);
route('/tools/tempmail', handlers.toolsTempmail);
route('/tools/hd', handlers.toolsHd, { upload: true });
route('/tools/removebg', handlers.toolsRemovebg, { upload: true });
// Shortlink: POST buat, GET statistik (perilaku lama dipertahankan).
router.post('/tools/shortlink', auth, parseMultipart, handlers.shortlinkCreate);
router.get('/tools/shortlink', auth, handlers.shortlinkStats);

/* Canvas lama */
route('/canvas/quote', handlers.canvasQuote);
route('/canvas/profile', handlers.canvasProfile);
route('/canvas/welcome', handlers.canvasWelcome);
route('/canvas/lyric', handlers.canvasLyric);
route('/canvas/nowplaying', handlers.canvasNowPlaying);
route('/canvas/fakecall', handlers.canvasFakeCall);

/* Canvas baru (GET query atau POST JSON/form/multipart upload foto) */
const CANVAS_KINDS = [
  'lyricdev', 'cardisplay', 'fakeff', 'nanobanana', 'imgtoimg', 'ktj',
  'fakecallandro', 'fakecallios', 'igqc', 'postig', 'ttqc', 'igstory',
  'spotifycover', 'profile-yt', 'posterlagu', 'meme-hamburger',
];
for (const kind of CANVAS_KINDS) {
  route(`/canvas/${kind}`, handlers.canvas(kind), { upload: true });
}
route('/canvas/profileyt', handlers.canvas('profile-yt'), { upload: true });
route('/canvas/spotify-cover', handlers.canvas('spotifycover'), { upload: true });
// Status job canvas (hasil SVG, bukan MP4).
for (const kind of ['lyricdev', 'posterlagu', 'meme-hamburger']) {
  router.get(`/canvas/${kind}/:id`, auth, handlers.canvasJob(kind));
}

/* Stalker */
route('/stalker/github', handlers.stalkGithub);
route('/stalker/roblox', handlers.stalkRoblox);
route('/stalker/telegram', handlers.stalkTelegram);
route('/stalker/tiktok', handlers.stalkTiktok);
route(['/stalker/x', '/stalker/twitter'], handlers.stalkX);
route('/stalker/threads', handlers.stalkThreads);
route('/stalker/instagram', handlers.stalkInstagram);
route(['/stalker/ff', '/stalker/freefire'], handlers.stalkFF);
route(['/stalker/ml', '/stalker/mobilelegends'], handlers.stalkML);

/* AI */
route('/ai/image', handlers.aiImage);
route('/ai/nanobanana', handlers.canvas('nanobanana'), { upload: true });
route('/ai/imgtoimg', handlers.canvas('imgtoimg'), { upload: true });

module.exports = router;
