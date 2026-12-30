'use strict';

const path = require('path');

const rootDir = path.join(__dirname, '..', '..');

function toInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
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
  paymentProvider: process.env.PAYMENT_PROVIDER || '',
  paymentApiKey: process.env.PAYMENT_API_KEY || '',
  paymentInstructions: process.env.PAYMENT_INSTRUCTIONS || '',
  creator: 'Revinza',
};

module.exports = config;
