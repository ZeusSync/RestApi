'use strict';

const crypto = require('crypto');
const config = require('../config/env');

// Sesi login: cookie httpOnly berisi payload + tanda tangan HMAC.
// SESSION_SECRET wajib di production; fallback API_KEY / acak per-boot
// (acak = sesi hangus tiap restart, hanya untuk dev).
const secret = config.sessionSecret || config.apiKey || crypto.randomBytes(32).toString('hex');
if (!config.sessionSecret && config.env === 'production') {
  console.warn('[auth] PERINGATAN: SESSION_SECRET kosong. Isi di .env supaya sesi login aman dan awet.');
}

const COOKIE = 'revinza_session';
const MAX_AGE = 30 * 24 * 60 * 60; // 30 hari

function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function createSessionCookie(userId) {
  return sign({ uid: userId, exp: Math.floor(Date.now() / 1000) + MAX_AGE });
}

function readSession(req) {
  const raw = (req.headers.cookie || '').split(';')
    .map((c) => c.trim()).find((c) => c.startsWith(COOKIE + '='));
  if (!raw) return null;
  let value;
  try { value = decodeURIComponent(raw.slice(COOKIE.length + 1)); } catch { return null; }
  const [body, sig] = value.split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!payload.uid || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch { return null; }
}

function isHttps(req) {
  return Boolean(req && (req.secure || req.get?.('x-forwarded-proto') === 'https'
    || String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim() === 'https'));
}

function setSessionCookie(req, res, userId) {
  const cookie = `${COOKIE}=${encodeURIComponent(createSessionCookie(userId))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE}${isHttps(req) ? '; Secure' : ''}`;
  if (typeof res.appendHeader === 'function') res.appendHeader('Set-Cookie', cookie);
  else res.setHeader('Set-Cookie', cookie);
}

function clearSessionCookie(req, res) {
  // Bentuk lama clearSessionCookie(res) tetap diterima.
  if (!res) { res = req; req = null; }
  const cookie = `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isHttps(req) ? '; Secure' : ''}`;
  if (typeof res.appendHeader === 'function') res.appendHeader('Set-Cookie', cookie);
  else res.setHeader('Set-Cookie', cookie);
}

// getSession: alias nama lama. File di server panel pernah beda versi
// (auth/apiKey lama memanggil getSession) dan itu bikin /api/me 500
// "getSession is not a function" sehingga web menganggap belum login.
module.exports = {
  readSession, getSession: readSession, setSessionCookie, clearSessionCookie,
  createSessionCookie, isHttps, COOKIE,
};
