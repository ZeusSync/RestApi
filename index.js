'use strict';

// Revinza API v2 — Express.
// Jalankan langsung:  node index.js   (atau npm start)
// Dipasang ke Express BaseBotz:  require('./revinza-api').mount(app)

require('dotenv').config();

const config = require('./src/config/env');
const createApp = require('./src/app');
const docsRouter = require('./src/routes/docs');
const legacyRouter = require('./src/routes/legacy');
const v1Router = require('./src/routes/v1');

const app = createApp();

/**
 * Pasang endpoint ke aplikasi Express yang sudah ada (mis. BaseBotz)
 * tanpa mengubah route/fitur yang sudah berjalan di sana.
 * Catatan: host app perlu express.json() sendiri untuk POST/PUT/PATCH.
 */
function mount(hostApp) {
  hostApp.use('/api/v1', v1Router);
  hostApp.use('/api', legacyRouter);
  console.log('[Revinza API] endpoint aktif di /api/v1/*, /api/maknalagu, /api/kacaurus, /api/ai, /api/tts, /api/dangerline');
}

if (require.main === module) {
  if (!config.apiKey) {
    console.warn('[Revinza API] PERINGATAN: API_KEY kosong, endpoint terbuka tanpa autentikasi. Isi API_KEY di .env untuk production.');
  }
  const server = app.listen(config.port, () => {
    console.log(`[Revinza API] jalan di port ${config.port} (env: ${config.env})`);
  });

  const shutdown = (signal) => {
    console.log(`[Revinza API] ${signal}, menutup server...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

module.exports = { app, mount, docsRouter };
