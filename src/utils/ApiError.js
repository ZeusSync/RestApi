'use strict';

class ApiError extends Error {
  constructor(statusCode, message, code) {
    super(message);
    this.statusCode = statusCode;
    this.code = code || 'ERROR';
  }

  static badRequest(message) { return new ApiError(400, message, 'BAD_REQUEST'); }
  static unauthorized(message = 'API key salah atau belum diisi') { return new ApiError(401, message, 'UNAUTHORIZED'); }
  static notFound(message = 'Data tidak ditemukan') { return new ApiError(404, message, 'NOT_FOUND'); }
  static tooMany(message = 'Terlalu banyak request, tunggu sebentar') { return new ApiError(429, message, 'RATE_LIMITED'); }
}

module.exports = ApiError;
