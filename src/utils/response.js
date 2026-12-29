'use strict';

const config = require('../config/env');

// Format respons konsisten untuk /api/v1/* :
// { success, creator, message, data, meta? }
function sendSuccess(res, statusCode, message, data, meta) {
  const body = { success: true, creator: config.creator, message, data };
  if (meta) body.meta = meta;
  return res.status(statusCode).json(body);
}

// Format lama { status, creator, result } dipertahankan untuk
// /api/maknalagu, /api/kacaurus, /api/ai, /api/dangerline supaya
// pemakai lama (bot) tidak rusak.
function sendLegacy(res, result) {
  return res.status(200).json({ status: true, creator: config.creator, result });
}

function sendLegacyError(res, statusCode, message) {
  return res.status(statusCode).json({ status: false, creator: config.creator, message });
}

module.exports = { sendSuccess, sendLegacy, sendLegacyError };
