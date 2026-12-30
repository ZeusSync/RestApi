'use strict';

const config = require('../config/env');
const ApiError = require('../utils/ApiError');

// 404 untuk route yang tidak ada.
function notFound(req, res) {
  const legacy = /^\/api\/(maknalagu|kacaurus|ai|tts|dangerline|dongengline|download|search|canvas|play|stalker|tools|scrape)/.test(req.path);
  if (legacy) {
    return res.status(404).json({
      status: false,
      creator: config.creator,
      message: 'endpoint tidak ditemukan, buka / untuk daftar endpoint',
    });
  }
  return res.status(404).json({
    success: false,
    creator: config.creator,
    message: `Endpoint ${req.method} ${req.originalUrl} tidak ditemukan`,
    error: { code: 'NOT_FOUND' },
  });
}

// Error handler terpusat. Semua error keluar sebagai JSON konsisten.
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  // Body JSON rusak dari express.json()
  if (err.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    err = ApiError.badRequest('Body harus JSON yang valid');
  }
  if (err.type === 'entity.too.large') {
    err = new ApiError(413, 'Body terlalu besar', 'PAYLOAD_TOO_LARGE');
  }

  const statusCode = err.statusCode || 500;
  const message = statusCode === 500 && config.env === 'production'
    ? 'Terjadi kesalahan di server'
    : err.message;

  if (statusCode >= 500) console.error('[error]', req.method, req.originalUrl, err);

  // Endpoint lama: bentuk error legacy, pesan jujur untuk 4xx/503.
  if (/^\/api\/(maknalagu|kacaurus|ai|tts|dangerline|dongengline|download|search|canvas|play|stalker|tools|scrape)/.test(req.path)) {
    return res.status(statusCode).json({
      status: false,
      creator: config.creator,
      message: statusCode === 500 ? 'Terjadi kesalahan di server, coba lagi sebentar' : err.message,
    });
  }

  return res.status(statusCode).json({
    success: false,
    creator: config.creator,
    message,
    error: { code: err.code || 'INTERNAL_ERROR' },
  });
}

module.exports = { notFound, errorHandler };
