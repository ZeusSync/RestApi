'use strict';

const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const config = require('../config/env');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');
const userService = require('../services/userService');
const session = require('../services/sessionService');
const orderService = require('../services/orderService');
const extraService = require('../services/extraService');
const catalog = require('../docsCatalog');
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

function currentSession(req) {
  try {
    const read = session.readSession || session.getSession;
    return read ? read(req) : null;
  } catch (err) {
    console.error('[auth] baca sesi gagal:', err.message);
    return null;
  }
}

function currentUser(req) {
  const payload = currentSession(req);
  return payload ? userService.getById(payload.uid) : null;
}

function requireLogin(req, res, next) {
  const user = currentUser(req);
  if (!user) return next(ApiError.unauthorized('Belum login. Login Google dulu di /dashboard'));
  req.user = user;
  req.sessionPayload = currentSession(req);
  return next();
}

function requireOwner(req, res, next) {
  if (!userService.isOwner(req.user)) {
    return next(new ApiError(403, 'Khusus owner', 'FORBIDDEN'));
  }
  return next();
}

const notConfigured = (message) => new ApiError(503, message, 'NOT_CONFIGURED');
const wantsJson = (req) => req.accepts(['html', 'json']) === 'json';

/* ---------- halaman ---------- */
// /riwayat dan /system bisa halaman HTML atau JSON (Accept:
// application/json), jadi ditangani handler khusus di bawah.
// /beli = alias /harga (form checkout ada di sana).
router.get(
  ['/dashboard', '/profile', '/owner', '/harga', '/beli', '/login', '/app',
    '/installpanel', '/subdomain', '/panelfree'],
  (req, res) => res.sendFile(appPage)
);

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
function sessionInfo(req) {
  const payload = req.sessionPayload || currentSession(req);
  return {
    method: String(req.user.id).startsWith('dev-') ? 'Dev (lokal)' : 'Google',
    loginAt: req.user.lastLoginAt || null,
    expiresAt: payload?.exp ? new Date(payload.exp * 1000).toISOString() : null,
  };
}

router.get('/api/me', requireLogin, (req, res) =>
  sendSuccess(res, 200, 'Profil kamu', userService.publicUser(req.user, sessionInfo(req))));

router.patch('/api/me', requireLogin, (req, res) => {
  try {
    userService.updateProfile(req.user, {
      name: req.body?.name,
      picture: req.body?.picture,
      resetPicture: Boolean(req.body?.resetPicture),
    });
  } catch (err) { throw ApiError.badRequest(err.message); }
  return sendSuccess(res, 200, 'Profil diperbarui', userService.publicUser(req.user, sessionInfo(req)));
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
router.get('/api/owner/stats', requireLogin, requireOwner, (req, res) => {
  const pending = orderService.pendingOrders();
  return sendSuccess(res, 200, 'Statistik owner', {
    ...userService.stats(),
    pendingOrders: pending.length,
    pendingOrdersList: pending.slice(0, 20),
    payment: orderService.paymentStatus(),
  });
});

router.post('/api/owner/plan', requireLogin, requireOwner, (req, res) => {
  const { email, plan, months, days } = req.body || {};
  if (!email || !plan) throw ApiError.badRequest('Isi email dan plan');
  try {
    const result = days !== undefined && days !== null && days !== ''
      ? userService.setPlanDays(email, plan, days, req.user.email)
      : userService.setPlan(email, plan, months, req.user.email);
    return sendSuccess(res, 200, plan === 'free' ? 'Paket dicabut ke Free' : 'Paket diatur', result);
  } catch (err) { throw ApiError.badRequest(err.message); }
});

router.post('/api/owner/limit', requireLogin, requireOwner, (req, res) => {
  const { email, amount } = req.body || {};
  if (!email || amount === undefined || amount === null || amount === '') {
    throw ApiError.badRequest('Isi email dan amount');
  }
  try {
    const result = userService.addBonus(email, amount, req.user.email);
    return sendSuccess(res, 200, result.added < 0 ? 'Limit dikurangi' : 'Limit ditambah', result);
  } catch (err) { throw ApiError.badRequest(err.message); }
});

router.get('/api/owner/orders', requireLogin, requireOwner, (req, res) =>
  sendSuccess(res, 200, 'Semua order', orderService.ordersAll().slice(0, 100)));

/* ---------- status, riwayat, system info publik ---------- */
function riwayatPayload() {
  const st = userService.stats();
  return {
    requestsToday: st.requestsToday,
    requestsTotal: st.requestsTotal,
    totalHits: st.requestsTotal,
    totalEndpoints: catalog.length,
    endpoints: st.topEndpoints,
    topEndpoints: st.topEndpoints,
    allEndpoints: st.allEndpoints,
    daily7: st.daily7,
    dailySince: st.dailySince,
  };
}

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
router.get('/api/riwayat', (req, res) =>
  sendSuccess(res, 200, 'Riwayat hit endpoint', riwayatPayload()));
router.get('/riwayat', (req, res) => {
  if (wantsJson(req)) return sendSuccess(res, 200, 'Riwayat hit endpoint', riwayatPayload());
  return res.sendFile(appPage);
});

// Info sistem aman untuk publik: TANPA IP, hostname, path, atau secret.
function systemInfo() {
  const st = userService.stats();
  const cpus = os.cpus() || [];
  let idle = 0; let total = 0;
  for (const cpu of cpus) {
    const t = cpu.times || {};
    idle += t.idle || 0;
    total += (t.user || 0) + (t.nice || 0) + (t.sys || 0) + (t.idle || 0) + (t.irq || 0);
  }
  const memTotal = os.totalmem();
  const memFree = os.freemem();
  let disk = null;
  try {
    if (typeof fs.statfsSync === 'function') {
      const s = fs.statfsSync(config.rootDir);
      const diskTotal = s.blocks * s.bsize;
      const diskFree = s.bavail * s.bsize;
      disk = {
        totalBytes: diskTotal, freeBytes: diskFree, usedBytes: diskTotal - diskFree,
        usedPercent: diskTotal ? Math.round((diskTotal - diskFree) / diskTotal * 1000) / 10 : null,
      };
    }
  } catch { disk = null; }
  const procMem = process.memoryUsage();
  return {
    status: 'ok',
    version: pkg.version,
    uptimeSeconds: Math.floor(process.uptime()),
    serverUptimeSeconds: Math.floor(os.uptime()),
    timestamp: new Date().toISOString(),
    timeWIB: new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long',
      year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    }).format(new Date()),
    totalEndpoints: catalog.length,
    endpoints: catalog.map((e) => ({ method: e.method, path: e.path, title: e.title, cat: e.cat })),
    totalHits: st.requestsTotal,
    requestsToday: st.requestsToday,
    requestsTotal: st.requestsTotal,
    topEndpoints: st.topEndpoints,
    daily7: st.daily7,
    cpu: {
      cores: cpus.length,
      model: cpus[0]?.model || null,
      loadAverage: os.loadavg().map((n) => Math.round(n * 100) / 100),
      // Persentase sibuk sejak boot (snapshot os.cpus), perkiraan kasar.
      usedPercent: total ? Math.round((1 - idle / total) * 1000) / 10 : null,
    },
    memory: {
      totalBytes: memTotal, freeBytes: memFree, usedBytes: memTotal - memFree,
      usedPercent: memTotal ? Math.round((memTotal - memFree) / memTotal * 1000) / 10 : null,
    },
    disk,
    runtime: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      processMemoryBytes: procMem.rss,
      heapUsedBytes: procMem.heapUsed,
    },
  };
}
router.get('/api/system-info', (req, res) =>
  sendSuccess(res, 200, 'Info sistem Revinza API', systemInfo()));
router.get('/system', (req, res) => {
  if (wantsJson(req)) return sendSuccess(res, 200, 'Info sistem Revinza API', systemInfo());
  return res.sendFile(appPage);
});

router.get('/s/:code', (req, res) => {
  const target = extraService.shortlinkResolve(req.params.code);
  if (!target) throw ApiError.notFound('Shortlink tidak ditemukan');
  return res.redirect(302, target);
});

/* ---------- checkout (manual sampai provider asli terverifikasi) ---------- */
router.get('/api/payment-status', (req, res) =>
  sendSuccess(res, 200, 'Status pembayaran', orderService.paymentStatus()));
router.get('/api/checkout/price', (req, res) => {
  try {
    return sendSuccess(res, 200, 'Harga', orderService.priceFor(req.query || {}));
  } catch (err) { throw ApiError.badRequest(err.message); }
});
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
      orderService.markPaid(req.params.id, req.user.email));
  } catch (err) { throw ApiError.badRequest(err.message); }
});

/* =====================================================================
 * Fitur dashboard: subdomain (Cloudflare), install panel, panel free.
 * Data lokal di config.featuresFile (mode 0600). Bila kredensial env
 * belum ada, endpoint terkait balas 503 jujur — tidak pura-pura jalan,
 * token tidak dipotong bila gagal.
 * ===================================================================== */
let feat = { subdomains: [], installRequests: [], panelAccounts: {}, panelLedger: [] };
try {
  const parsed = JSON.parse(fs.readFileSync(config.featuresFile, 'utf8'));
  if (parsed && typeof parsed === 'object') {
    feat = {
      subdomains: Array.isArray(parsed.subdomains) ? parsed.subdomains : [],
      installRequests: Array.isArray(parsed.installRequests) ? parsed.installRequests : [],
      panelAccounts: (parsed.panelAccounts && typeof parsed.panelAccounts === 'object')
        ? parsed.panelAccounts : {},
      panelLedger: Array.isArray(parsed.panelLedger) ? parsed.panelLedger : [],
    };
  }
} catch (err) {
  if (err.code !== 'ENOENT' && !(err instanceof SyntaxError)) throw err;
  if (err instanceof SyntaxError) {
    const backup = `${config.featuresFile}.corrupt-${Date.now()}`;
    fs.renameSync(config.featuresFile, backup);
    console.error(`[features] data korup, dicadangkan ke ${backup}`);
  }
}
function persistFeat() {
  fs.mkdirSync(path.dirname(config.featuresFile), { recursive: true });
  const tmp = `${config.featuresFile}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(feat, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, config.featuresFile);
}

// Rate limit sederhana per kunci (in-memory).
const rateBuckets = new Map();
function rateAllow(key, max, windowMs) {
  const now = Date.now();
  const list = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= max) { rateBuckets.set(key, list); return false; }
  list.push(now);
  rateBuckets.set(key, list);
  return true;
}

async function fetchJson(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { status: res.status, ok: res.ok, json, text };
  } finally { clearTimeout(timer); }
}

/* ---------- subdomain gratis (Cloudflare API asli) ---------- */
const subdomainConfigured = () => Boolean(
  config.cfApiToken && (config.cfZoneId || config.cfZoneName));
let cfZoneCache = null;
async function cfApi(pathname, options = {}) {
  const { status, json } = await fetchJson(`https://api.cloudflare.com/client/v4${pathname}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${config.cfApiToken}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  if (!json || json.success !== true) {
    const msg = json?.errors?.[0]?.message || `Cloudflare error ${status}`;
    throw new ApiError(status >= 400 && status < 500 ? 400 : 502, `Cloudflare: ${msg}`, 'CLOUDFLARE_ERROR');
  }
  return json.result;
}
async function resolveCfZone() {
  if (cfZoneCache) return cfZoneCache;
  if (config.cfZoneId && config.cfZoneName) {
    cfZoneCache = { id: config.cfZoneId, name: config.cfZoneName };
  } else if (config.cfZoneId) {
    const zone = await cfApi(`/zones/${encodeURIComponent(config.cfZoneId)}`);
    cfZoneCache = { id: zone.id, name: zone.name };
  } else {
    const zones = await cfApi(`/zones?name=${encodeURIComponent(config.cfZoneName)}`);
    if (!zones?.length) throw new ApiError(502, 'Zone Cloudflare tidak ditemukan', 'CLOUDFLARE_ERROR');
    cfZoneCache = { id: zones[0].id, name: zones[0].name };
  }
  return cfZoneCache;
}
const RESERVED_LABELS = new Set(['www', 'api', 'mail', 'ftp', 'admin', 'panel', 'ns1', 'ns2',
  'cpanel', 'webmail', 'root', 'owner', 'dashboard', 'docs', 'login', 'system', 'beli']);
const mySubdomains = (userId) => feat.subdomains
  .filter((s) => s.userId === userId && s.status === 'active')
  .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

router.get('/api/subdomain/history', requireLogin, (req, res) =>
  sendSuccess(res, 200, 'Subdomain kamu', {
    configured: subdomainConfigured(),
    zone: config.cfZoneName || null,
    maxPerUser: config.subdomainMaxPerUser,
    items: mySubdomains(req.user.id),
    note: subdomainConfigured() ? null
      : 'Subdomain belum aktif: owner perlu mengisi CF_API_TOKEN dan CF_ZONE_ID/CF_ZONE_NAME di .env server.',
  }));

async function createSubdomain(req, res) {
  if (!subdomainConfigured()) {
    throw notConfigured('Subdomain belum aktif: CF_API_TOKEN dan zone Cloudflare belum diatur di server.');
  }
  if (!rateAllow(`subdomain:${req.user.id}`, 10, 3600000)) {
    throw ApiError.tooMany('Terlalu banyak percobaan buat subdomain, tunggu 1 jam');
  }
  const label = String(req.body?.label || req.body?.name || '').trim().toLowerCase();
  const type = String(req.body?.type || 'A').trim().toUpperCase();
  const target = String(req.body?.target || req.body?.content || '').trim().toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) {
    throw ApiError.badRequest('Nama subdomain 1-63 karakter: huruf kecil, angka, strip (tidak di awal/akhir)');
  }
  if (RESERVED_LABELS.has(label)) throw ApiError.badRequest('Nama subdomain itu dicadangkan, pilih nama lain');
  if (type !== 'A' && type !== 'CNAME') throw ApiError.badRequest('Type harus A atau CNAME');
  if (type === 'A' && !/^(\d{1,3}\.){3}\d{1,3}$/.test(target)) {
    throw ApiError.badRequest('Target type A harus alamat IPv4');
  }
  if (type === 'CNAME' && !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(target)) {
    throw ApiError.badRequest('Target type CNAME harus hostname, contoh server.example.com');
  }
  if (mySubdomains(req.user.id).length >= config.subdomainMaxPerUser) {
    throw ApiError.badRequest(`Maksimal ${config.subdomainMaxPerUser} subdomain per user`);
  }
  if (feat.subdomains.some((s) => s.label === label && s.status === 'active')) {
    throw ApiError.badRequest('Subdomain itu sudah dipakai');
  }
  const zone = await resolveCfZone();
  const record = await cfApi(`/zones/${zone.id}/dns_records`, {
    method: 'POST',
    body: JSON.stringify({
      type, name: `${label}.${zone.name}`, content: target, ttl: 1, proxied: false,
    }),
  });
  const item = {
    id: crypto.randomUUID(), userId: req.user.id, email: req.user.email,
    label, fqdn: `${label}.${zone.name}`, type, target,
    cfRecordId: record.id, status: 'active', createdAt: new Date().toISOString(),
  };
  feat.subdomains.push(item);
  persistFeat();
  return sendSuccess(res, 201, 'Subdomain dibuat', item);
}
router.post('/api/subdomain/create', requireLogin, asyncHandler(createSubdomain));
router.post('/api/subdomain', requireLogin, asyncHandler(createSubdomain));

router.delete('/api/subdomain/:id', requireLogin, asyncHandler(async (req, res) => {
  const item = feat.subdomains.find((s) => s.id === req.params.id && s.status === 'active');
  if (!item || (item.userId !== req.user.id && !userService.isOwner(req.user))) {
    throw ApiError.notFound('Subdomain tidak ditemukan');
  }
  if (!subdomainConfigured()) {
    throw notConfigured('Subdomain belum aktif: CF_API_TOKEN dan zone Cloudflare belum diatur di server.');
  }
  const zone = await resolveCfZone();
  await cfApi(`/zones/${zone.id}/dns_records/${encodeURIComponent(item.cfRecordId)}`, { method: 'DELETE' });
  item.status = 'deleted';
  item.deletedAt = new Date().toISOString();
  persistFeat();
  return sendSuccess(res, 200, 'Subdomain dihapus', item);
}));

/* ---------- install panel (permintaan, dikerjakan owner) ---------- */
const HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i;
router.get('/api/installpanel/history', requireLogin, (req, res) => {
  const owner = userService.isOwner(req.user);
  const items = feat.installRequests
    .filter((r) => owner || r.userId === req.user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return sendSuccess(res, 200, 'Riwayat install panel', {
    configured: config.installPanelEnabled,
    items,
    note: config.installPanelEnabled
      ? 'Permintaan masuk antrean owner. Password VPS jangan pernah dikirim lewat web ini.'
      : 'Install panel belum aktif: owner perlu mengaktifkan INSTALLPANEL_ENABLED=1 di .env server.',
  });
});
router.get('/api/installpanel/status', requireLogin, (req, res) =>
  sendSuccess(res, 200, 'Status install panel', {
    configured: config.installPanelEnabled,
    note: 'Instalasi dikerjakan owner secara manual; password VPS tidak diminta/disimpan di web ini.',
  }));

router.post('/api/installpanel/request', requireLogin, (req, res) => {
  if (!config.installPanelEnabled) {
    throw notConfigured('Install panel belum aktif di server ini.');
  }
  if (req.body?.password || req.body?.pass || req.body?.sshPassword) {
    throw ApiError.badRequest('Jangan kirim password VPS lewat web ini. Owner akan menghubungimu untuk akses aman.');
  }
  if (!rateAllow(`installpanel:${req.user.id}`, 3, 86400000)) {
    throw ApiError.tooMany('Maksimal 3 permintaan install panel per hari');
  }
  const host = String(req.body?.host || '').trim().toLowerCase();
  const username = String(req.body?.username || 'root').trim();
  const port = Number.parseInt(req.body?.port, 10) || 22;
  const panelDomain = String(req.body?.panelDomain || '').trim().toLowerCase();
  const nodeDomain = String(req.body?.nodeDomain || '').trim().toLowerCase();
  const note = String(req.body?.note || '').trim().slice(0, 500);
  if (!HOST_RE.test(host) || host.length > 253) throw ApiError.badRequest('Host/IP VPS tidak valid');
  if (!/^[a-z_][a-z0-9_-]{0,31}$/i.test(username)) throw ApiError.badRequest('Username SSH tidak valid');
  if (port < 1 || port > 65535) throw ApiError.badRequest('Port SSH 1-65535');
  if (panelDomain && !HOST_RE.test(panelDomain)) throw ApiError.badRequest('Domain panel tidak valid');
  if (nodeDomain && !HOST_RE.test(nodeDomain)) throw ApiError.badRequest('Domain node tidak valid');
  const item = {
    id: crypto.randomUUID(), userId: req.user.id, email: req.user.email,
    host, username, port, panelDomain: panelDomain || null, nodeDomain: nodeDomain || null,
    note: note || null, status: 'menunggu_owner', createdAt: new Date().toISOString(),
  };
  feat.installRequests.push(item);
  persistFeat();
  userService.logAudit('installpanel', `${req.user.email} minta install panel di ${host}`, req.user.email);
  return sendSuccess(res, 201, 'Permintaan install panel diterima, menunggu owner', item);
});

/* ---------- panel free (Pterodactyl + token ledger lokal) ---------- */
const panelConfigured = () => Boolean(config.panelUrl && config.panelPtla && config.panelPtLc);
const panelCreateReady = () => panelConfigured() && config.panelEggId > 0
  && config.panelLocationId > 0
  && ((config.panelDockerImage && config.panelStartup) || config.panelNestId > 0);

function panelAccount(user) {
  let account = feat.panelAccounts[user.id];
  if (!account) {
    let code;
    do { code = crypto.randomBytes(5).toString('hex').slice(0, 8).toUpperCase(); }
    while (Object.values(feat.panelAccounts).some((a) => a.referralCode === code));
    account = {
      userId: user.id, email: user.email, tokens: 0,
      referralCode: code, referredBy: null,
      panelUserId: null, username: null, server: null,
      adDate: null, adCountToday: 0, lastAdClaimAt: null,
      createdAt: new Date().toISOString(),
    };
    feat.panelAccounts[user.id] = account;
    persistFeat();
  }
  account.email = user.email;
  return account;
}
function ledgerAdd(account, delta, reason) {
  account.tokens = Math.max(0, (account.tokens || 0) + delta);
  const entry = {
    id: crypto.randomUUID(), userId: account.userId, email: account.email,
    delta, reason, balanceAfter: account.tokens, at: new Date().toISOString(),
  };
  feat.panelLedger.unshift(entry);
  feat.panelLedger = feat.panelLedger.slice(0, 1000);
  persistFeat();
  return entry;
}
const myLedger = (userId) => feat.panelLedger.filter((e) => e.userId === userId).slice(0, 20);
const referralCount = (account) => Object.values(feat.panelAccounts)
  .filter((a) => a.referredBy === account.userId).length;

function panelfreeStatus(user) {
  const account = panelAccount(user);
  return {
    configured: panelConfigured(),
    createReady: panelCreateReady(),
    tokens: account.tokens,
    costs: {
      create: config.panelfreeCreateCost,
      extendPerDay: config.panelfreeExtendCostPerDay,
      adReward: config.panelfreeAdReward,
      adWaitSeconds: config.panelfreeAdWaitSeconds,
      adDailyCap: config.panelfreeAdDailyCap,
      referralReward: config.panelfreeReferralReward,
    },
    server: account.server,
    username: account.username,
    referralCode: account.referralCode,
    referredBy: Boolean(account.referredBy),
    referralCount: referralCount(account),
    ledger: myLedger(user.id),
    note: panelConfigured() ? null
      : 'Server panel belum aktif: owner perlu mengisi PANEL_URL, PANEL_PTLA, dan PANEL_PTLC di .env. Token/referral/ad tetap bisa dikumpulkan.',
  };
}

async function panelApi(kind, pathname, options = {}) {
  const key = kind === 'client' ? config.panelPtLc : config.panelPtla;
  const { status, ok, json } = await fetchJson(`${config.panelUrl}${pathname}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  }, 15000);
  if (status === 204) return null;
  if (!ok) {
    const msg = json?.errors?.[0]?.detail || json?.message || `Panel error ${status}`;
    throw new ApiError(status === 404 ? 404 : 502, `Panel: ${msg}`, 'PANEL_ERROR');
  }
  return json;
}
function requirePanelServer(req) {
  const account = panelAccount(req.user);
  if (!panelConfigured()) {
    throw notConfigured('Panel belum aktif: PANEL_URL/PANEL_PTLA/PANEL_PTLC belum diatur di server. Token kamu tidak dipotong.');
  }
  if (!account.server) throw ApiError.badRequest('Kamu belum punya server panel free');
  return account;
}

router.get('/api/panelfree/status', requireLogin, (req, res) =>
  sendSuccess(res, 200, 'Status panel free', panelfreeStatus(req.user)));
router.get('/api/panelfree/token', requireLogin, (req, res) => {
  const account = panelAccount(req.user);
  return sendSuccess(res, 200, 'Token panel free', {
    tokens: account.tokens, ledger: myLedger(req.user.id),
  });
});

router.post('/api/panelfree/create', requireLogin, asyncHandler(async (req, res) => {
  const account = panelAccount(req.user);
  if (!panelConfigured()) {
    throw notConfigured('Panel belum aktif: PANEL_URL/PANEL_PTLA/PANEL_PTLC belum diatur di server. Token kamu tidak dipotong.');
  }
  if (!panelCreateReady()) {
    throw notConfigured('Panel belum siap buat server: owner perlu PANEL_EGG_ID, PANEL_LOCATION_ID, dan PANEL_DOCKER_IMAGE+PANEL_STARTUP (atau PANEL_NEST_ID) di .env. Token kamu tidak dipotong.');
  }
  if (account.server) throw ApiError.badRequest('Kamu sudah punya server panel free');
  if (account.tokens < config.panelfreeCreateCost) {
    throw ApiError.badRequest(`Token kurang: butuh ${config.panelfreeCreateCost}, saldo kamu ${account.tokens}. Kumpulkan dari ad/referral.`);
  }
  const name = String(req.body?.name || 'server-revinza').trim().slice(0, 60) || 'server-revinza';
  let panelPassword = null;
  if (!account.panelUserId) {
    const base = String(req.user.email).split('@')[0].replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 16) || 'revinza';
    const username = `${base}${crypto.randomBytes(3).toString('hex')}`.slice(0, 30);
    panelPassword = crypto.randomBytes(12).toString('base64url');
    const created = await panelApi('application', '/api/application/users', {
      method: 'POST',
      body: JSON.stringify({
        email: req.user.email, username,
        first_name: String(req.user.name || 'Revinza').slice(0, 40), last_name: 'Revinza',
        password: panelPassword, root_admin: false, language: 'en',
      }),
    });
    account.panelUserId = created?.attributes?.id;
    account.username = username;
    persistFeat();
    if (!account.panelUserId) throw new ApiError(502, 'Panel tidak mengembalikan user baru', 'PANEL_ERROR');
  }
  let dockerImage = config.panelDockerImage;
  let startup = config.panelStartup;
  if ((!dockerImage || !startup) && config.panelNestId > 0) {
    const egg = await panelApi('application',
      `/api/application/nests/${config.panelNestId}/eggs/${config.panelEggId}`);
    dockerImage = dockerImage || egg?.attributes?.docker_image || '';
    startup = startup || egg?.attributes?.startup || '';
  }
  const created = await panelApi('application', '/api/application/servers', {
    method: 'POST',
    body: JSON.stringify({
      name, user: account.panelUserId, egg: config.panelEggId,
      docker_image: dockerImage, startup, environment: {},
      limits: {
        memory: config.panelMemoryMb, swap: 0, disk: config.panelDiskMb,
        io: 500, cpu: config.panelCpuPercent,
      },
      feature_limits: { databases: 0, allocations: 1, backups: 0 },
      deploy: { locations: [config.panelLocationId], dedicated_ip: false, port_range: [] },
      start_on_completion: true,
    }),
  });
  const attr = created?.attributes || {};
  account.server = {
    id: attr.id, uuid: attr.uuid, identifier: attr.identifier, name: attr.name || name,
    expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
    createdAt: new Date().toISOString(),
  };
  // Token dipotong HANYA setelah server benar-benar tercipta.
  ledgerAdd(account, -config.panelfreeCreateCost, 'create-server');
  userService.logAudit('panelfree-create', `${req.user.email} buat server panel free`, req.user.email);
  return sendSuccess(res, 201, 'Server panel free dibuat (30 hari)', {
    ...panelfreeStatus(req.user),
    panelUrl: config.panelUrl,
    panelUsername: account.username,
    // Password hanya tampil sekali ini, tidak disimpan di server kami.
    panelPassword,
  });
}));

router.post('/api/panelfree/extend', requireLogin, (req, res) => {
  const account = requirePanelServer(req);
  const days = Number.parseInt(req.body?.days, 10);
  if (!Number.isFinite(days) || days < 1 || days > 90) {
    throw ApiError.badRequest('Perpanjang 1-90 hari');
  }
  const cost = days * config.panelfreeExtendCostPerDay;
  if (account.tokens < cost) {
    throw ApiError.badRequest(`Token kurang: butuh ${cost}, saldo kamu ${account.tokens}`);
  }
  const base = account.server.expiresAt && new Date(account.server.expiresAt) > new Date()
    ? new Date(account.server.expiresAt) : new Date();
  account.server.expiresAt = new Date(base.getTime() + days * 86400000).toISOString();
  ledgerAdd(account, -cost, `extend-${days}-hari`);
  return sendSuccess(res, 200, `Server diperpanjang ${days} hari`, panelfreeStatus(req.user));
});

router.post('/api/panelfree/power', requireLogin, asyncHandler(async (req, res) => {
  const account = requirePanelServer(req);
  const signal = String(req.body?.signal || '').toLowerCase();
  if (!['start', 'stop', 'restart', 'kill'].includes(signal)) {
    throw ApiError.badRequest('signal harus start, stop, restart, atau kill');
  }
  await panelApi('client',
    `/api/client/servers/${encodeURIComponent(account.server.identifier)}/power`,
    { method: 'POST', body: JSON.stringify({ signal }) });
  return sendSuccess(res, 200, `Power ${signal} dikirim`, { signal });
}));

router.get('/api/panelfree/resources', requireLogin, asyncHandler(async (req, res) => {
  const account = requirePanelServer(req);
  const data = await panelApi('client',
    `/api/client/servers/${encodeURIComponent(account.server.identifier)}/resources`);
  return sendSuccess(res, 200, 'Resource server', data?.attributes || data);
}));

router.post('/api/panelfree/reset-password', requireLogin, asyncHandler(async (req, res) => {
  const account = requirePanelServer(req);
  if (!account.panelUserId) throw ApiError.badRequest('Akun panel belum terhubung');
  const current = await panelApi('application', `/api/application/users/${account.panelUserId}`);
  const a = current?.attributes || {};
  const panelPassword = crypto.randomBytes(12).toString('base64url');
  await panelApi('application', `/api/application/users/${account.panelUserId}`, {
    method: 'PATCH',
    body: JSON.stringify({
      email: a.email || req.user.email, username: a.username || account.username,
      first_name: a.first_name || 'Revinza', last_name: a.last_name || 'Revinza',
      password: panelPassword, root_admin: false, language: a.language || 'en',
    }),
  });
  return sendSuccess(res, 200, 'Password panel diganti, simpan sekarang (hanya tampil sekali)', {
    panelUrl: config.panelUrl, panelUsername: account.username, panelPassword,
  });
}));

router.post('/api/panelfree/delete', requireLogin, asyncHandler(async (req, res) => {
  const account = requirePanelServer(req);
  await panelApi('application', `/api/application/servers/${account.server.id}`, { method: 'DELETE' });
  account.server = null;
  persistFeat();
  userService.logAudit('panelfree-delete', `${req.user.email} hapus server panel free`, req.user.email);
  return sendSuccess(res, 200, 'Server panel free dihapus (token tidak kembali)', panelfreeStatus(req.user));
}));

/* referral + ad token (nyata lokal, jalan tanpa panel) */
router.get('/api/panelfree/referral', requireLogin, (req, res) => {
  const account = panelAccount(req.user);
  return sendSuccess(res, 200, 'Referral panel free', {
    code: account.referralCode,
    link: `${baseUrl(req)}/panelfree?ref=${account.referralCode}`,
    reward: config.panelfreeReferralReward,
    count: referralCount(account),
    alreadyClaimed: Boolean(account.referredBy),
  });
});
router.post('/api/panelfree/referral', requireLogin, (req, res) => {
  const account = panelAccount(req.user);
  const code = String(req.body?.code || '').trim().toUpperCase();
  if (!code) throw ApiError.badRequest('Isi kode referral');
  if (account.referredBy) throw ApiError.badRequest('Kamu sudah pernah klaim referral');
  const inviter = Object.values(feat.panelAccounts).find((a) => a.referralCode === code);
  if (!inviter) throw ApiError.badRequest('Kode referral tidak ditemukan');
  if (inviter.userId === req.user.id) throw ApiError.badRequest('Tidak bisa klaim kode referral sendiri');
  account.referredBy = inviter.userId;
  ledgerAdd(account, config.panelfreeReferralReward, 'referral-claim');
  ledgerAdd(inviter, config.panelfreeReferralReward, 'referral-invite');
  return sendSuccess(res, 200, `Referral berhasil, +${config.panelfreeReferralReward} token`, panelfreeStatus(req.user));
});

const adSessions = new Map();
router.post('/api/panelfree/token/ad/start', requireLogin, (req, res) => {
  const account = panelAccount(req.user);
  const today = userService.todayWIB();
  if (account.adDate !== today) { account.adDate = today; account.adCountToday = 0; persistFeat(); }
  if (account.adCountToday >= config.panelfreeAdDailyCap) {
    throw ApiError.tooMany(`Batas klaim ad hari ini (${config.panelfreeAdDailyCap}x) sudah habis, coba besok`);
  }
  const claimId = crypto.randomUUID();
  const readyAt = Date.now() + config.panelfreeAdWaitSeconds * 1000;
  adSessions.set(claimId, { userId: req.user.id, readyAt, expiresAt: Date.now() + 600000 });
  return sendSuccess(res, 200, 'Sesi ad dimulai', {
    claimId, waitSeconds: config.panelfreeAdWaitSeconds,
    reward: config.panelfreeAdReward, readyAt: new Date(readyAt).toISOString(),
    claimedToday: account.adCountToday, dailyCap: config.panelfreeAdDailyCap,
  });
});
router.post('/api/panelfree/token/ad/claim', requireLogin, (req, res) => {
  const account = panelAccount(req.user);
  const claimId = String(req.body?.claimId || '');
  const adSession = adSessions.get(claimId);
  if (!adSession || adSession.userId !== req.user.id) {
    throw ApiError.badRequest('Sesi ad tidak ditemukan, mulai lagi');
  }
  if (Date.now() > adSession.expiresAt) {
    adSessions.delete(claimId);
    throw ApiError.badRequest('Sesi ad kedaluwarsa, mulai lagi');
  }
  if (Date.now() < adSession.readyAt) {
    const sisa = Math.ceil((adSession.readyAt - Date.now()) / 1000);
    throw ApiError.badRequest(`Tunggu ${sisa} detik lagi sebelum klaim`);
  }
  const today = userService.todayWIB();
  if (account.adDate !== today) { account.adDate = today; account.adCountToday = 0; }
  if (account.adCountToday >= config.panelfreeAdDailyCap) {
    throw ApiError.tooMany(`Batas klaim ad hari ini (${config.panelfreeAdDailyCap}x) sudah habis, coba besok`);
  }
  adSessions.delete(claimId);
  account.adCountToday += 1;
  account.lastAdClaimAt = new Date().toISOString();
  ledgerAdd(account, config.panelfreeAdReward, 'ad-claim');
  return sendSuccess(res, 200, `+${config.panelfreeAdReward} token dari ad`, panelfreeStatus(req.user));
});

/* owner panel free */
router.get('/api/panelfree/owner', requireLogin, requireOwner, (req, res) =>
  sendSuccess(res, 200, 'Panel free (owner)', {
    configured: panelConfigured(),
    createReady: panelCreateReady(),
    accounts: Object.values(feat.panelAccounts).map((a) => ({
      email: a.email, tokens: a.tokens, referralCode: a.referralCode,
      referralCount: referralCount(a), username: a.username, server: a.server,
    })),
    ledger: feat.panelLedger.slice(0, 50),
  }));
router.post('/api/panelfree/owner/token', requireLogin, requireOwner, (req, res) => {
  const email = String(req.body?.email || '').toLowerCase();
  const amount = Number.parseInt(req.body?.amount, 10);
  if (!email || !Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 100000) {
    throw ApiError.badRequest('Isi email dan amount 1-100000 (negatif untuk mengurangi)');
  }
  const target = userService.getByEmail(email);
  if (!target) throw ApiError.badRequest('User belum pernah login, token panel free belum bisa dikasih');
  const account = panelAccount(target);
  ledgerAdd(account, amount, 'owner-adjust');
  userService.logAudit('panelfree-token', `${email} ${amount > 0 ? '+' : ''}${amount} token (saldo ${account.tokens})`, req.user.email);
  return sendSuccess(res, 200, 'Token panel free diatur', {
    email, tokens: account.tokens,
  });
});

module.exports = router;
