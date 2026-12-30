'use strict';

const express = require('express');
const path = require('path');
const config = require('../config/env');

const router = express.Router();
const page = path.join(config.rootDir, 'public', 'index.html');

// Halaman dokumentasi interaktif (kategori, search, modal TRY).
router.get(['/', '/docs'], (req, res) => res.sendFile(page));

// Halaman legal publik (dibutuhkan Google OAuth consent screen).
router.get('/privacy', (req, res) => res.sendFile(path.join(config.rootDir, 'public', 'privacy.html')));
router.get('/privacy-policy', (req, res) => res.redirect(301, '/privacy'));
router.get('/terms', (req, res) => res.sendFile(path.join(config.rootDir, 'public', 'terms.html')));

module.exports = router;
