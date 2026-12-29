'use strict';

const crypto = require('crypto');
const config = require('../config/env');
const ApiError = require('../utils/ApiError');
const userService = require('../services/userService');
const { sendLegacyError } = require('../utils/response');

function keysMatch(given, expected) {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(String(expected || ''));
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractKey(req) {
  const header = req.get('x-api-key');
  if (header) return header;
  const auth = req.get('authorization') || '';
  if (/^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, '');
  // ?apikey= dipertahankan untuk endpoint lama / pemakaian dari bot.
  return req.query.apikey || '';
}

/**
 * Autentikasi API key, dua jalur:
 * 1. Master key (API_KEY di .env) — tanpa kuota, buat owner/bot sendiri.
 * 2. Key user dari dashboard (login Google) — kena kuota harian paketnya.
 * Request gagal (>=400) kuotanya di-refund.
 * Kalau API_KEY kosong dan REQUIRE_API_KEY tidak aktif, endpoint terbuka
 * (perilaku lama), tapi key user yang dikirim tetap dihitung kuotanya.
 */
function authenticate(req, res, legacy) {
  const key = extractKey(req);
  if (config.apiKey && keysMatch(key, config.apiKey)) return { ok: true };

  const found = userService.findByApiKey(key);
  if (found) {
    const endpoint = `${req.method} ${req.baseUrl || ''}${req.path}`;
    const quota = userService.consumeQuota(found.user, endpoint);
    if (!quota) {
      return { ok: false, status: 429, message: 'Kuota harian habis, reset jam 00:00 WIB. Naik paket atau tambah limit di halaman Harga.' };
    }
    found.record.lastUsedAt = new Date().toISOString();
    res.set({
      'X-Quota-Limit': quota.limit,
      'X-Quota-Used': quota.used,
      'X-Quota-Left': quota.left,
    });
    res.on('finish', () => {
      if (res.statusCode >= 400) userService.refundQuota(found.user, endpoint);
    });
    req.apiUser = found.user;
    return { ok: true };
  }

  if (!config.apiKey && !config.requireApiKey) return { ok: true };
  return {
    ok: false,
    status: 401,
    message: legacy ? 'apikey salah atau belum diisi' : 'API key salah atau belum diisi. Login Google di /dashboard buat dapat key gratis.',
  };
}

function requireApiKey(req, res, next) {
  const result = authenticate(req, res, false);
  if (result.ok) return next();
  return next(new ApiError(result.status, result.message, result.status === 429 ? 'QUOTA_EXCEEDED' : 'UNAUTHORIZED'));
}

// Varian endpoint lama: bentuk error-nya { status:false, creator, message }.
function requireApiKeyLegacy(req, res, next) {
  const result = authenticate(req, res, true);
  if (result.ok) return next();
  return sendLegacyError(res, result.status, result.message);
}

module.exports = { requireApiKey, requireApiKeyLegacy };
