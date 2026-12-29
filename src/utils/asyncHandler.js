'use strict';

// Bungkus handler async supaya error-nya diteruskan ke errorHandler.
module.exports = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
