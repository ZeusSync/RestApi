'use strict';

const express = require('express');
const path = require('path');
const config = require('../config/env');

const router = express.Router();
const page = path.join(config.rootDir, 'public', 'index.html');

// Halaman dokumentasi interaktif (kategori, search, modal TRY).
router.get(['/', '/docs'], (req, res) => res.sendFile(page));

module.exports = router;
