'use strict';

const rateLimit = require('express-rate-limit');
const config = require('../config/env');

function buildLimiter(max, legacy) {
  return rateLimit({
    windowMs: config.rateLimit.windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler(req, res) {
      if (legacy) {
        return res.status(429).json({
          status: false,
          creator: config.creator,
          message: 'terlalu banyak request, tunggu sebentar',
        });
      }
      return res.status(429).json({
        success: false,
        creator: config.creator,
        message: 'Terlalu banyak request, tunggu sebentar',
        error: { code: 'RATE_LIMITED' },
      });
    },
  });
}

// /api/v1/* : sesuai RATE_LIMIT_MAX (default 100/menit/IP)
const apiLimiter = buildLimiter(config.rateLimit.max, false);
// Endpoint lama: tetap 30/menit/IP seperti sebelumnya (upstream AI/TTS berat)
const legacyLimiter = buildLimiter(30, true);

module.exports = { apiLimiter, legacyLimiter };
