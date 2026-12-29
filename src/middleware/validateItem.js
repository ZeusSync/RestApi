'use strict';

const ApiError = require('../utils/ApiError');

const STATUSES = ['active', 'inactive'];

/**
 * Validasi body item.
 * partial=false (POST/PUT): title wajib.
 * partial=true  (PATCH)   : semua opsional, minimal satu field valid.
 * Field tak dikenal dibuang, bukan disimpan.
 */
function validateItem({ partial = false } = {}) {
  return (req, res, next) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return next(ApiError.badRequest('Body harus berupa object JSON'));
    }

    const data = {};

    if (body.title !== undefined) {
      if (typeof body.title !== 'string' || !body.title.trim()) {
        return next(ApiError.badRequest('title wajib berupa teks tidak kosong'));
      }
      if (body.title.trim().length > 200) {
        return next(ApiError.badRequest('title maksimal 200 karakter'));
      }
      data.title = body.title.trim();
    } else if (!partial) {
      return next(ApiError.badRequest('title wajib diisi'));
    }

    if (body.description !== undefined) {
      if (body.description !== null && typeof body.description !== 'string') {
        return next(ApiError.badRequest('description harus berupa teks'));
      }
      if (typeof body.description === 'string' && body.description.length > 5000) {
        return next(ApiError.badRequest('description maksimal 5000 karakter'));
      }
      data.description = body.description === null ? '' : body.description.trim();
    }

    if (body.tags !== undefined) {
      if (!Array.isArray(body.tags) || body.tags.some((t) => typeof t !== 'string' || !t.trim())) {
        return next(ApiError.badRequest('tags harus array teks tidak kosong'));
      }
      if (body.tags.length > 20) {
        return next(ApiError.badRequest('tags maksimal 20'));
      }
      data.tags = [...new Set(body.tags.map((t) => t.trim().toLowerCase()))];
    }

    if (body.status !== undefined) {
      if (!STATUSES.includes(body.status)) {
        return next(ApiError.badRequest(`status harus salah satu: ${STATUSES.join(', ')}`));
      }
      data.status = body.status;
    }

    if (partial && Object.keys(data).length === 0) {
      return next(ApiError.badRequest('Isi minimal satu field: title, description, tags, status'));
    }

    req.validated = data;
    return next();
  };
}

module.exports = validateItem;
