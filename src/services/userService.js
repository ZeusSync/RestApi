'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config/env');

/**
 * User, API key, dan kuota harian.
 * Data di data/users.json (mode 0600). API key user disimpan sebagai
 * hash SHA-256 — key asli hanya ditampilkan sekali saat dibuat.
 * Kuota reset tiap hari jam 00:00 WIB; request gagal (>=400) tidak
 * mengurangi kuota (di-refund middleware).
 */
const PLANS = {
  free: { label: 'Free', dailyQuota: 250, maxKeys: 1, price: 0 },
  premium: { label: 'Premium', dailyQuota: 1000, maxKeys: 3, price: 7000 },
  vip: { label: 'VIP', dailyQuota: 10000, maxKeys: 10, price: 20000 },
};

let db = { users: [], pending: {} };
try {
  const parsed = JSON.parse(fs.readFileSync(config.usersFile, 'utf8'));
  if (parsed && Array.isArray(parsed.users)) db = { users: parsed.users, pending: parsed.pending || {} };
} catch (err) {
  if (err.code !== 'ENOENT' && !(err instanceof SyntaxError)) throw err;
  if (err instanceof SyntaxError) {
    const backup = `${config.usersFile}.corrupt-${Date.now()}`;
    fs.renameSync(config.usersFile, backup);
    console.error(`[users] data korup, dicadangkan ke ${backup}`);
  }
}

let saveQueue = Promise.resolve();
function persist() {
  const snapshot = JSON.stringify(db, null, 2);
  saveQueue = saveQueue.then(async () => {
    await fs.promises.mkdir(path.dirname(config.usersFile), { recursive: true });
    const tmp = `${config.usersFile}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmp, snapshot, { mode: 0o600 });
    await fs.promises.rename(tmp, config.usersFile);
  }).catch((err) => console.error('[users] gagal menyimpan:', err.message));
  return saveQueue;
}

const hashKey = (key) => crypto.createHash('sha256').update(String(key)).digest('hex');
const todayWIB = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const isOwner = (user) => !!user && config.ownerEmails.includes(String(user.email).toLowerCase());

// Record user lama / hasil versi server lain bisa beda bentuk (usage,
// hits, apiKeys belum ada). Lengkapi di tempat supaya jalur kuota tidak
// throw dan bikin semua endpoint TRY 500.
function normalizeUser(user) {
  if (!user || typeof user !== 'object') return user;
  if (!Array.isArray(user.apiKeys)) user.apiKeys = [];
  if (!user.usage || typeof user.usage !== 'object') user.usage = { date: todayWIB(), count: 0, total: 0 };
  if (typeof user.usage.count !== 'number') user.usage.count = Number(user.usage.count) || 0;
  if (typeof user.usage.total !== 'number') user.usage.total = Number(user.usage.total) || 0;
  if (!user.hits || typeof user.hits !== 'object' || Array.isArray(user.hits)) user.hits = {};
  if (typeof user.bonusLimit !== 'number') user.bonusLimit = Number(user.bonusLimit) || 0;
  if (!PLANS[user.plan]) user.plan = 'free';
  return user;
}
db.users.forEach(normalizeUser);

function effectivePlan(user) {
  if (isOwner(user)) return 'vip';
  if (user.plan && user.plan !== 'free' && user.planExpiresAt
      && new Date(user.planExpiresAt).getTime() < Date.now()) {
    user.plan = 'free';
    user.planExpiresAt = null;
    persist();
  }
  return PLANS[user.plan] ? user.plan : 'free';
}

function quotaOf(user) {
  normalizeUser(user);
  const plan = PLANS[effectivePlan(user)];
  const today = todayWIB();
  if (user.usage.date !== today) user.usage = { date: today, count: 0, total: user.usage.total || 0 };
  const limit = plan.dailyQuota + (user.bonusLimit || 0);
  return { plan: effectivePlan(user), limit, used: user.usage.count, left: Math.max(0, limit - user.usage.count), total: user.usage.total || 0 };
}

function makeKey(user, custom) {
  let key;
  if (custom) {
    const word = String(custom).trim().toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(word)) throw new Error('Kata custom 3-24 karakter: huruf kecil, angka, underscore');
    key = `revinza_${word}`;
    if (db.users.some((u) => u.apiKeys.some((k) => k.hash === hashKey(key)))) {
      throw new Error('API key custom itu sudah dipakai orang lain');
    }
  } else {
    key = 'revinza_key' + crypto.randomBytes(6).toString('base64url').replace(/[-_]/g, '').slice(0, 8).toLowerCase();
  }
  const record = {
    id: crypto.randomUUID(),
    hash: hashKey(key),
    prefix: key.slice(0, 16) + '…',
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
  user.apiKeys.push(record);
  persist();
  return { key, record };
}

function upsertGoogleUser(profile) {
  const email = String(profile.email || '').toLowerCase();
  let user = db.users.find((u) => u.id === profile.id || u.email === email);
  const now = new Date().toISOString();
  let createdKey = null;
  if (!user) {
    user = {
      id: profile.id,
      email,
      name: profile.name || email.split('@')[0],
      picture: profile.picture || '',
      plan: 'free',
      planExpiresAt: null,
      bonusLimit: 0,
      apiKeys: [],
      usage: { date: todayWIB(), count: 0, total: 0 },
      hits: {},
      createdAt: now,
      lastLoginAt: now,
    };
    const grant = db.pending[email];
    if (grant) {
      if (grant.plan) { user.plan = grant.plan; user.planExpiresAt = grant.planExpiresAt || null; }
      if (grant.bonusLimit) user.bonusLimit = grant.bonusLimit;
      delete db.pending[email];
    }
    db.users.push(user);
    createdKey = makeKey(user).key;
  } else {
    normalizeUser(user);
    user.id = profile.id || user.id;
    if (profile.picture && !user.customPicture) user.picture = profile.picture;
    user.lastLoginAt = now;
    if (!user.apiKeys.length) createdKey = makeKey(user).key;
  }
  persist();
  return { user, createdKey };
}

const getById = (id) => db.users.find((u) => u.id === id) || null;
const getByEmail = (email) => db.users.find((u) => u.email === String(email).toLowerCase()) || null;

function findByApiKey(key) {
  if (!key) return null;
  const hash = hashKey(key);
  for (const user of db.users) {
    const record = (user.apiKeys || []).find((k) => k.hash === hash);
    if (record) return { user, record };
  }
  return null;
}

/** Potong kuota 1. Balik null kalau kuota habis. */
function consumeQuota(user, endpoint) {
  normalizeUser(user);
  const q = quotaOf(user);
  if (q.left <= 0) return null;
  user.usage.count += 1;
  user.usage.total = (user.usage.total || 0) + 1;
  if (endpoint) user.hits[endpoint] = (user.hits[endpoint] || 0) + 1;
  persist();
  return quotaOf(user);
}

function refundQuota(user, endpoint) {
  normalizeUser(user);
  if (user.usage.date === todayWIB() && user.usage.count > 0) user.usage.count -= 1;
  if ((user.usage.total || 0) > 0) user.usage.total -= 1;
  if (endpoint && user.hits[endpoint] > 0) user.hits[endpoint] -= 1;
  persist();
}

function createKey(user, custom) {
  const plan = PLANS[effectivePlan(user)];
  if (user.apiKeys.length >= plan.maxKeys) {
    throw new Error(`Paket ${plan.label} maksimal ${plan.maxKeys} API key. Hapus key lama atau naik paket.`);
  }
  if (custom && effectivePlan(user) === 'free' && !isOwner(user)) {
    throw new Error('API key custom khusus Premium/VIP');
  }
  return makeKey(user, custom);
}

function revokeKey(user, keyId) {
  const before = user.apiKeys.length;
  user.apiKeys = user.apiKeys.filter((k) => k.id !== keyId);
  if (user.apiKeys.length === before) return false;
  persist();
  return true;
}

function publicUser(user) {
  const q = quotaOf(user);
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    picture: user.picture,
    plan: q.plan,
    planLabel: PLANS[q.plan].label,
    planExpiresAt: user.planExpiresAt,
    isOwner: isOwner(user),
    quota: { limit: q.limit, used: q.used, left: q.left, total: q.total, bonusLimit: user.bonusLimit || 0 },
    apiKeys: user.apiKeys.map((k) => ({ id: k.id, prefix: k.prefix, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt })),
    maxKeys: PLANS[q.plan].maxKeys,
    hits: user.hits || {},
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
  };
}

function setPlan(email, plan, months) {
  if (!PLANS[plan]) throw new Error('Paket tidak dikenal');
  const user = getByEmail(email);
  const m = Math.min(36, Math.max(1, Number.parseInt(months, 10) || 1));
  const base = user && user.plan === plan && user.planExpiresAt && new Date(user.planExpiresAt) > new Date()
    ? new Date(user.planExpiresAt) : new Date();
  base.setMonth(base.getMonth() + m);
  const expires = plan === 'free' ? null : base.toISOString();
  if (user) {
    user.plan = plan;
    user.planExpiresAt = expires;
  } else {
    db.pending[String(email).toLowerCase()] = { ...(db.pending[String(email).toLowerCase()] || {}), plan, planExpiresAt: expires };
  }
  persist();
  return { email: String(email).toLowerCase(), plan, planExpiresAt: expires, pending: !user };
}

function addBonus(email, amount) {
  const n = Math.min(100000, Math.max(1, Number.parseInt(amount, 10) || 0));
  if (!n) throw new Error('Jumlah limit tidak valid');
  const user = getByEmail(email);
  if (user) user.bonusLimit = (user.bonusLimit || 0) + n;
  else {
    const key = String(email).toLowerCase();
    db.pending[key] = { ...(db.pending[key] || {}), bonusLimit: (db.pending[key]?.bonusLimit || 0) + n };
  }
  persist();
  return { email: String(email).toLowerCase(), added: n, pending: !user };
}

function stats() {
  const today = todayWIB();
  const byPlan = { free: 0, premium: 0, vip: 0 };
  let requestsToday = 0;
  let requestsTotal = 0;
  const endpointHits = {};
  for (const user of db.users) {
    normalizeUser(user);
    byPlan[effectivePlan(user)] += 1;
    if (user.usage.date === today) requestsToday += user.usage.count;
    requestsTotal += user.usage.total || 0;
    for (const [ep, n] of Object.entries(user.hits || {})) endpointHits[ep] = (endpointHits[ep] || 0) + n;
  }
  return {
    totalUsers: db.users.length,
    byPlan,
    requestsToday,
    requestsTotal,
    topEndpoints: Object.entries(endpointHits).sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([endpoint, hits]) => ({ endpoint, hits })),
    users: db.users.map((u) => publicUser(u)),
  };
}

module.exports = {
  normalizeUser,
  PLANS, upsertGoogleUser, getById, getByEmail, findByApiKey,
  consumeQuota, refundQuota, createKey, revokeKey, publicUser,
  setPlan, addBonus, stats, isOwner, quotaOf,
};
