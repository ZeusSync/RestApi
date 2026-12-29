'use strict';
// Controller tahap 3: Canvas, Stalker, Tools, AI Image.
const svc = require('../services/extraService');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const { sendSuccess, sendLegacy, sendLegacyError } = require('../utils/response');

function wrap(legacy, message, run) {
  return asyncHandler(async (req, res) => {
    try {
      const data = await run(req);
      // Canvas &format=svg -> gambar langsung.
      if (data && data.format === 'svg' && String(req.query.format).toLowerCase() === 'svg') {
        const svg = Buffer.from(data.image.split(',')[1], 'base64');
        return res.type('image/svg+xml').send(svg);
      }
      return legacy ? sendLegacy(res, data) : sendSuccess(res, 200, message, data);
    } catch (e) {
      const bad = /^(isi parameter|parameter .* kepanjangan|URL tidak valid|Link bukan|Hanya URL|Alamat lokal|custom )/.test(e.message);
      if (legacy) return sendLegacyError(res, bad ? 400 : 422, e.message);
      throw new ApiError(bad ? 400 : 422, e.message, bad ? 'BAD_REQUEST' : 'UPSTREAM_FAILED');
    }
  });
}
const base = (req) => `${req.protocol}://${req.get('host')}`;

const defs = {
  canvasQuote: ['Canvas Quote', (req) => svc.canvasQuote(req.query)],
  canvasProfile: ['Canvas Profile', (req) => svc.canvasProfile(req.query)],
  canvasWelcome: ['Canvas Welcome', (req) => svc.canvasWelcome(req.query)],
  canvasLyric: ['Canvas Lirik', (req) => svc.canvasLyric(req.query)],
  canvasNowPlaying: ['Canvas Now Playing', (req) => svc.canvasNowPlaying(req.query)],
  canvasFakeCall: ['Canvas Fake Call', (req) => svc.canvasFakeCall(req.query)],
  stalkGithub: ['Profil GitHub', (req) => svc.stalkGithub(req.query.username)],
  stalkRoblox: ['Profil Roblox', (req) => svc.stalkRoblox(req.query.username || req.query.id)],
  stalkTelegram: ['Profil Telegram', (req) => svc.stalkTelegram(req.query.username)],
  stalkTiktok: ['Profil TikTok', (req) => svc.stalkTiktok(req.query.username)],
  toolsBase64: ['Base64', (req) => svc.toolsBase64(req.query)],
  toolsHash: ['Hash', (req) => svc.toolsHash(req.query)],
  toolsUuid: ['UUID', () => svc.toolsUuid()],
  toolsPassword: ['Password Generator', (req) => svc.toolsPassword(req.query)],
  toolsQrcode: ['QR Code', (req) => svc.toolsQrcode(req.query)],
  toolsWhois: ['Whois Domain', (req) => svc.toolsWhois(req.query)],
  shortlinkCreate: ['Shortlink dibuat', (req) => svc.shortlinkCreate(req.body, base(req))],
  shortlinkStats: ['Statistik shortlink', (req) => svc.shortlinkStats(req.query.code)],
  aiImage: ['AI Image', (req) => svc.aiImage(req.query)],
  searchDeezer: ['Hasil pencarian Deezer', (req) => svc.searchDeezer(req.query.q || req.query.query, req.query.limit)],
  spotifyInfo: ['Info Spotify', (req) => svc.spotifyInfo(req.query.url || req.query.q)],
  downloadInstagram: ['Hasil download Instagram', (req) => svc.downloadInstagram(req.query.url || req.query.q)],
};

const legacy = {}; const v1 = {};
for (const [name, [message, run]] of Object.entries(defs)) {
  legacy[name] = wrap(true, message, run);
  v1[name] = wrap(false, message, run);
}
module.exports = { legacy, v1 };
