'use strict';

const path = require('path');

const rootDir = path.join(__dirname, '..', '..');

function toInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
function toIntAllowZero(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}
function dataPath(envValue, fallbackName) {
  return path.isAbsolute(envValue || '')
    ? envValue
    : path.join(rootDir, envValue || fallbackName);
}

const config = {
  rootDir,
  env: process.env.NODE_ENV || 'development',
  // Panel Pterodactyl mengisi SERVER_PORT; VPS biasa pakai PORT.
  port: toInt(process.env.API_PORT || process.env.SERVER_PORT || process.env.PORT, 3000),
  apiKey: process.env.API_KEY || '',
  corsOrigin: process.env.CORS_ORIGIN || '*',
  trustProxy: process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true',
  rateLimit: {
    windowMs: toInt(process.env.RATE_LIMIT_WINDOW_MS, 60_000),
    max: toInt(process.env.RATE_LIMIT_MAX, 100),
  },
  dataFile: path.isAbsolute(process.env.DATA_FILE || '')
    ? process.env.DATA_FILE
    : path.join(rootDir, process.env.DATA_FILE || 'data/items.json'),
  usersFile: path.isAbsolute(process.env.USERS_FILE || '')
    ? process.env.USERS_FILE
    : path.join(rootDir, process.env.USERS_FILE || 'data/users.json'),
  // Login Google + dashboard. Isi di .env server, jangan commit.
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  sessionSecret: process.env.SESSION_SECRET || '',
  ownerEmails: (process.env.OWNER_EMAILS || '')
    .split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
  // 1 = semua endpoint ber-API-key wajib key (master atau key user).
  // Kosong/0 + API_KEY kosong = terbuka, perilaku lama dipertahankan.
  requireApiKey: process.env.REQUIRE_API_KEY === '1' || process.env.REQUIRE_API_KEY === 'true',
  // Login dev tanpa Google, HANYA untuk tes lokal. Jangan aktifkan di production.
  devLogin: process.env.DEV_LOGIN === '1',
  shortlinksFile: path.isAbsolute(process.env.SHORTLINKS_FILE || '')
    ? process.env.SHORTLINKS_FILE
    : path.join(rootDir, process.env.SHORTLINKS_FILE || 'data/shortlinks.json'),
  ordersFile: path.isAbsolute(process.env.ORDERS_FILE || '')
    ? process.env.ORDERS_FILE
    : path.join(rootDir, process.env.ORDERS_FILE || 'data/orders.json'),
  // Pembayaran: kosong = manual (owner konfirmasi). Isi provider+key asli
  // hanya di .env server bila webhook provider sudah dipasang & diverifikasi.
  // Opsional: key provider AI supaya tidak kena limit harian IP.
  aiApiKey: process.env.REVINZA_AI_KEY || process.env.POLLINATIONS_API_KEY || '',
  // Agen AI: provider bebas OpenAI-compatible (9Router/OpenRouter/Groq/dll).
  // Contoh 9Router lokal: AGENT_AI_BASE_URL=http://127.0.0.1:20128/v1
  agentAiBaseUrl: process.env.AGENT_AI_BASE_URL || '',
  agentAiKey: process.env.AGENT_AI_KEY || '',
  agentAiModel: process.env.AGENT_AI_MODEL || '',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || '',
  paymentProvider: process.env.PAYMENT_PROVIDER || '',
  paymentApiKey: process.env.PAYMENT_API_KEY || '',
  // Alias provider QRIS yang dipakai sebagian panel API Indonesia.
  // Terisi saja TIDAK mengaktifkan pembayaran otomatis: integrasi +
  // webhook provider asli harus dipasang & diverifikasi dulu, order
  // tetap pending_manual sampai itu ada (tidak pura-pura otomatis).
  meldapayApiKey: process.env.MELDAPAY_APIKEY || process.env.MELDAPAY_API_KEY || '',
  paymentInstructions: process.env.PAYMENT_INSTRUCTIONS || '',
  // Data fitur dashboard (subdomain, install panel, panel free/token).
  featuresFile: dataPath(process.env.FEATURES_FILE, 'data/features.json'),
  // Subdomain gratis via Cloudflare API asli. Butuh token + zone
  // (CF_ZONE_ID dan/atau CF_ZONE_NAME, mis. revinzabotz.eu.cc).
  cfApiToken: process.env.CF_API_TOKEN || process.env.CLOUDFLARE_API_TOKEN || '',
  cfZoneId: process.env.CF_ZONE_ID || process.env.CLOUDFLARE_ZONE_ID || '',
  cfZoneName: (process.env.CF_ZONE_NAME || process.env.SUBDOMAIN_ZONE || '').toLowerCase(),
  subdomainMaxPerUser: toInt(process.env.SUBDOMAIN_MAX_PER_USER, 5),
  // Panel free (Pterodactyl). PTLA = Application API key, PTLC = Client
  // API key. Tanpa PANEL_URL+PTLA+PTLC fitur server 503 jujur; token
  // ledger/referral/ad tetap jalan lokal.
  panelUrl: (process.env.PANEL_URL || process.env.PTERODACTYL_URL || '').replace(/\/+$/, ''),
  panelPtla: process.env.PANEL_PTLA || process.env.PTERODACTYL_PTLA || '',
  panelPtLc: process.env.PANEL_PTLC || process.env.PTERODACTYL_PTLC || '',
  panelEggId: toInt(process.env.PANEL_EGG_ID, 0),
  panelNestId: toInt(process.env.PANEL_NEST_ID, 0),
  panelLocationId: toInt(process.env.PANEL_LOCATION_ID, 0),
  panelDockerImage: process.env.PANEL_DOCKER_IMAGE || '',
  panelStartup: process.env.PANEL_STARTUP || '',
  panelMemoryMb: toInt(process.env.PANEL_MEMORY_MB, 1024),
  panelDiskMb: toInt(process.env.PANEL_DISK_MB, 5120),
  panelCpuPercent: toInt(process.env.PANEL_CPU_PERCENT, 100),
  panelfreeCreateCost: toInt(process.env.PANELFREE_CREATE_COST, 50),
  panelfreeExtendCostPerDay: toInt(process.env.PANELFREE_EXTEND_COST_PER_DAY, 2),
  panelfreeAdReward: toInt(process.env.PANELFREE_AD_REWARD, 5),
  panelfreeAdWaitSeconds: toIntAllowZero(process.env.PANELFREE_AD_WAIT_SECONDS, 15),
  panelfreeAdDailyCap: toInt(process.env.PANELFREE_AD_DAILY_CAP, 20),
  panelfreeReferralReward: toInt(process.env.PANELFREE_REFERRAL_REWARD, 20),
  // Install panel: 1 = terima permintaan instalasi (dikerjakan owner,
  // password VPS tidak pernah diminta/disimpan di web ini).
  installPanelEnabled: process.env.INSTALLPANEL_ENABLED === '1'
    || process.env.INSTALLPANEL_ENABLED === 'true',
  // Parity endpoint (semua opsional, kosong = jalur publik tanpa key /
  // 503 jujur untuk yang memang butuh provider):
  // - Spotify search resmi butuh kredensial app milik sendiri.
  spotifyClientId: process.env.SPOTIFY_CLIENT_ID || '',
  spotifyClientSecret: process.env.SPOTIFY_CLIENT_SECRET || '',
  // - RemoveBG asli butuh key remove.bg milik sendiri.
  removeBgApiKey: process.env.REMOVE_BG_API_KEY || process.env.REMOVEBG_API_KEY || '',
  removeBgApiUrl: process.env.REMOVE_BG_API_URL || '',
  // - HD lokal memakai ffmpeg di server bila ada (bukan AI upscale).
  ffmpegPath: process.env.FFMPEG_PATH || 'ffmpeg',
  // - Validator nickname FF/ML: URL template milik sendiri dengan
  //   placeholder {id} dan {zone}/{region}; kosong = coba sumber publik,
  //   gagal = field null + catatan jujur (tidak mengarang nickname).
  ffValidatorUrl: process.env.FF_VALIDATOR_URL || '',
  mlValidatorUrl: process.env.ML_VALIDATOR_URL || '',
  creator: 'Revinza',
};

module.exports = config;
