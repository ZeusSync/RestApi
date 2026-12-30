'use strict';

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const config = require('./config/env');
const docsRouter = require('./routes/docs');
const authRouter = require('./routes/auth');
const legacyRouter = require('./routes/legacy');
const v1Router = require('./routes/v1');
const parityRouter = require('./routes/parity');
const { notFound, errorHandler } = require('./middleware/errorHandler');

function createApp() {
  const app = express();

  if (config.trustProxy) app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors({
    origin: config.corsOrigin === '*'
      ? '*'
      : config.corsOrigin.split(',').map((o) => o.trim()),
  }));
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

  app.use('/', docsRouter);
  app.use('/', authRouter);
  app.use('/api/v1', v1Router);
  app.use('/api', legacyRouter);
  // Alias root gaya API publik: /download/* /search/* /tools/* dst.
  // Auth per-route di parity router, path lain tetap fallthrough.
  app.use('/', parityRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

module.exports = createApp;
