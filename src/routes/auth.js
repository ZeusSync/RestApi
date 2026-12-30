'use strict';

const express = require('express');
const crypto = require('crypto');
const path = require('path');
const config = require('../config/env');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');
const userService = require('../services/userService');
const session = require('../services/sessionService');
const orderService = require('../services/orderService');
const extraService = require('../services/extraService');
const pkg = require('../../package.json');

const router = express.Router();
const appPage = path.join(config.rootDir, 'public', 'app.html');

function baseUrl(req) {
  // Di belakang Cloudflare origin menerima http; proto asli ada di
  // x-forwarded-proto. redirect_uri Google harus https persis terdaftar.
  const proto = String(req.get('x-forwarded-proto') || req.protocol || 'http')
    .split(',')[0].trim();
  const host = String(req.get('x-forwarded-host') || req.get('host') || '')
    .split(',')[0].trim();
  return `${proto}://${host}`;
}

function currentUser(req) {
  try {
    const read = session.readSession || session.getSession;
    const payload = read ? read(req) : null;
    return payload ? userService.getById(payload.uid) : null;
  } catch (err) {
    // Sesi rusak/versi file beda tidak boleh jadi 500: anggap belum login.
    console.error('[auth] baca sesi gagal:', err.message);
    return null;
  }
}

function requireLogin(req, res, next) {
  const user = currentUser(req);
  if (!user) return next(ApiError.unauthorized('Belum login. Login Google dulu di /dashboard'));
  req.user = user;
  return next();
}

function requireOwner(req, res, next) {
  if (!userService.isOwner(req.user)) {
    return next(new ApiError(403, 'Khusus owner', 'FORBIDDEN'));
  }
  return next();
}

/* ---------- halaman ---------- */
router.get(['/dashboard', '/profile', '/owner', '/harga', '/login', '/app'], (req, res) => res.sendFile(appPage));

/* ---------- login Google (OAuth 2.0 code flow) ---------- */
router.get('/auth/google', (req, res) => {
  if (!config.googleClientId || !config.googleClientSecret) {
    return res.redirect('/dashboard?error=google-belum-diatur');
  }
  const state = crypto.randomBytes(16).toString('hex');
  const secure = baseUrl(req).startsWith('https://') ? '; Secure' : '';
  res.setHeader('Set-Cookie', `revinza_oauth_state=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${secure}`);
  const params = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: `${baseUrl(req)}/auth/google/callback`,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  return res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
});

router.get('/auth/google/callback', asyncHandler(async (req, res) => {
  const { code, state } = req.query;
  const cookieState = (req.headers.cookie || '').split(';')
    .map((c) => c.trim()).find((c) => c.startsWith('revinza_oauth_state='));
  if (!code || !state || !cookieState || cookieState.split('=')[1] !== state) {
    return res.redirect('/dashboard?error=login-gagal');
  }
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      redirect_uri: `${baseUrl(req)}/auth/google/callback`,
      grant_type: 'authorization_code',
    }),
  });
  const token = await tokenRes.json();
  if (!token.access_token) return res.redirect('/dashboard?error=login-gagal');

  const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${token.access_token}` },
  });
  const info = await infoRes.json();
  if (!info.sub || !info.email) return res.redirect('/dashboard?error=login-gagal');

  const { user, createdKey } = userService.upsertGoogleUser({
    id: info.sub, email: info.email, name: info.name, picture: info.picture,
  });
  session.setSessionCookie(req, res, user.id);
  // Key baru ditampilkan sekali lewat fragment (tidak terkirim ke server).
  return res.redirect('/dashboard' + (createdKey ? `#newkey=${encodeURIComponent(createdKey)}` : ''));
}));

router.post('/auth/logout', (req, res) => {
  session.clearSessionCookie(req, res);
  return sendSuccess(res, 200, 'Sudah logout', null);
});

// Login dev tanpa Google — hanya kalau DEV_LOGIN=1 (tes lokal).
router.post('/auth/dev', (req, res) => {
  if (!config.devLogin) throw ApiError.notFound('Endpoint tidak ditemukan');
  const email = String(req.body?.email || 'dev@revinza.local').toLowerCase();
  const { user, createdKey } = userService.upsertGoogleUser({
    id: 'dev-' + email, email, name: req.body?.name || 'Dev Revinza', picture: '',
  });
  session.setSessionCookie(req, res, user.id);
  return sendSuccess(res, 200, 'Login dev berhasil', { user: userService.publicUser(user), createdKey });
});

/* ---------- akun saya ---------- */
router.get('/api/me', requireLogin, (req, res) =>
  sendSuccess(res, 200, 'Profil kamu', userService.publicUser(req.user)));

router.patch('/api/me', requireLogin, (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (name) {
    if (name.length > 60) throw ApiError.badRequest('Nama maksimal 60 karakter');
    req.user.name = name;
  }
  return sendSuccess(res, 200, 'Profil diperbarui', userService.publicUser(req.user));
});

router.post('/api/me/keys', requireLogin, (req, res) => {
  try {
    const { key, record } = userService.createKey(req.user, req.body?.custom);
    return sendSuccess(res, 201, 'API key dibuat. Simpan sekarang, key asli hanya tampil sekali ini.', {
      key, id: record.id, prefix: record.prefix,
    });
  } catch (err) {
    throw ApiError.badRequest(err.message);
  }
});

router.delete('/api/me/keys/:id', requireLogin, (req, res) => {
  if (!userService.revokeKey(req.user, req.params.id)) throw ApiError.notFound('API key tidak ditemukan');
  return sendSuccess(res, 200, 'API key dicabut', null);
});

router.get('/api/plans', (req, res) => sendSuccess(res, 200, 'Daftar paket', userService.PLANS));

/* ---------- owner ---------- */
router.get('/api/owner/stats', requireLogin, requireOwner, (req, res) =>
  sendSuccess(res, 200, 'Statistik owner', userService.stats()));

router.post('/api/owner/plan', requireLogin, requireOwner, (req, res) => {
  const { email, plan, months } = req.body || {};
  if (!email || !plan) throw ApiError.badRequest('Isi email dan plan');
  try {
    return sendSuccess(res, 200, 'Paket diatur', userService.setPlan(email, plan, months));
  } catch (err) { throw ApiError.badRequest(err.message); }
});

router.post('/api/owner/limit', requireLogin, requireOwner, (req, res) => {
  const { email, amount } = req.body || {};
  if (!email || !amount) throw ApiError.badRequest('Isi email dan amount');
  try {
    return sendSuccess(res, 200, 'Limit ditambah', userService.addBonus(email, amount));
  } catch (err) { throw ApiError.badRequest(err.message); }
});


/* ---------- status, riwayat, shortlink publik ---------- */
router.get('/api/status', (req, res) => {
  const st = userService.stats();
  const data = {
    status: 'ok', version: pkg.version,
    uptimeSeconds: Math.floor(process.uptime()),
    requestsToday: st.requestsToday, requestsTotal: st.requestsTotal,
    topEndpoints: st.topEndpoints,
    timestamp: new Date().toISOString(),
  };
  // data + result sama isinya: frontend docs lama membaca result,
  // yang baru membaca data. status:true untuk pembaca bentuk legacy.
  return res.json({
    status: true, success: true, creator: config.creator,
    message: 'Status server', data, result: data,
  });
});
router.get('/api/riwayat', (req, res) => {
  const st = userService.stats();
  return sendSuccess(res, 200, 'Riwayat hit endpoint', {
    requestsToday: st.requestsToday, requestsTotal: st.requestsTotal,
    endpoints: st.topEndpoints,
  });
});
router.get('/s/:code', (req, res) => {
  const target = extraService.shortlinkResolve(req.params.code);
  if (!target) throw ApiError.notFound('Shortlink tidak ditemukan');
  return res.redirect(302, target);
});

/* ---------- checkout (manual sampai provider asli dipasang) ---------- */
router.post('/api/checkout', requireLogin, (req, res) => {
  try {
    const order = orderService.createOrder(req.user, req.body || {});
    return sendSuccess(res, 201, 'Order dibuat, menunggu pembayaran manual', order);
  } catch (err) { throw ApiError.badRequest(err.message); }
});
router.get('/api/checkout/:id', requireLogin, (req, res) => {
  const order = orderService.getOrder(req.params.id);
  if (!order || (order.userId !== req.user.id && !userService.isOwner(req.user))) {
    throw ApiError.notFound('Order tidak ditemukan');
  }
  return sendSuccess(res, 200, 'Status order', order);
});
router.get('/api/orders', requireLogin, (req, res) =>
  sendSuccess(res, 200, 'Riwayat order kamu', orderService.ordersOf(req.user.id)));
router.post('/api/owner/orders/:id/paid', requireLogin, requireOwner, (req, res) => {
  try {
    return sendSuccess(res, 200, 'Order ditandai paid, limit/paket ditambah',
      orderService.markPaid(req.params.id));
  } catch (err) { throw ApiError.badRequest(err.message); }
});

module.exports = router;
