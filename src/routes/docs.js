'use strict';

const express = require('express');
const path = require('path');
const config = require('../config/env');
const catalog = require('../docsCatalog');
const pkg = require('../../package.json');

const router = express.Router();
const page = path.join(config.rootDir, 'public', 'index.html');
const appPage = path.join(config.rootDir, 'public', 'app.html');

// Halaman dokumentasi interaktif (kategori, search, modal TRY).
router.get(['/', '/docs'], (req, res) => res.sendFile(page));

// Halaman aplikasi (dashboard/API key, harga, profile, owner, login).
// Sengaja didaftarkan di router ini juga, yang dipasang paling depan di
// app.js sebelum 404 handler: navigasi bawah docs menaut ke /dashboard
// dan /harga, jadi route halaman tidak boleh bergantung pada auth.js saja
// (versi auth.js lama di server belum punya route ini -> JSON 404).
router.get(
  ['/dashboard', '/harga', '/beli', '/profile', '/owner', '/login', '/app',
    '/installpanel', '/subdomain', '/panelfree'],
  (req, res) => res.sendFile(appPage)
);
// /riwayat dan /system sengaja tidak di sini: keduanya bisa membalas
// JSON (Accept: application/json), ditangani routes/auth.js.

// Katalog endpoint publik untuk frontend docs (statistik + daftar).
// Bentuk respons sengaja ganda: data/result sama isinya, tiap endpoint
// punya alias cat/category, title/name, desc/description, supaya
// frontend lama maupun baru sama-sama bisa membacanya.
router.get('/api/docs', (req, res) => {
  const endpoints = catalog.map((e) => ({
    ...e,
    category: e.cat,
    name: e.title,
    description: e.desc,
    url: e.path,
    public: Boolean(e.public),
  }));
  const categories = [...new Set(endpoints.map((e) => e.cat))].map((name) => {
    const list = endpoints.filter((e) => e.cat === name);
    return { name, total: list.length, endpoints: list };
  });
  const result = {
    name: 'Revinza API',
    version: pkg.version,
    total: endpoints.length,
    totalEndpoints: endpoints.length,
    totalCategories: categories.length,
    categories,
    endpoints,
  };
  return res.json({
    status: true,
    success: true,
    creator: config.creator,
    message: 'Daftar endpoint Revinza API',
    data: result,
    result,
  });
});

// Halaman legal publik (dibutuhkan Google OAuth consent screen).
router.get('/privacy', (req, res) => res.sendFile(path.join(config.rootDir, 'public', 'privacy.html')));
router.get('/privacy-policy', (req, res) => res.redirect(301, '/privacy'));
router.get('/terms', (req, res) => res.sendFile(path.join(config.rootDir, 'public', 'terms.html')));

module.exports = router;
