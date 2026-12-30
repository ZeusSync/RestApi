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
 * db.daily = pencatatan request per hari (WIB) untuk grafik owner,
 * mulai dicatat sejak fitur ini dipasang (hari lama tidak dikarang).
 * db.audit = aktivitas owner terakhir (plan/limit/order paid).
 */
const PLANS = {
  free: { label: 'Free', dailyQuota: 250, maxKeys: 1, price: 0 },
  premium: { label: 'Premium', dailyQuota: 1000, maxKeys: 3, price: 7000 },
  vip: { label: 'VIP', dailyQuota: 10000, maxKeys: 10, price: 20000 },
};

let db = { users: [], pending: {}, daily: {}, dailySince: null, audit: [] };
try {
  const parsed = JSON.parse(fs.readFileSync(config.usersFile, 'utf8'));
  if (parsed && Array.isArray(parsed.users)) {
    db = {
      users: parsed.users,
      pending: parsed.pending || {},
      daily: (parsed.daily && typeof parsed.daily === 'object') ? parsed.daily : {},
      dailySince: parsed.dailySince || null,
      audit: Array.isArray(parsed.audit) ? parsed.audit : [],
    };
  }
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
const wibDateOf = (date) => (date
  ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(date))
  : null);
const isOwner = (user) => !!user && config.ownerEmails.includes(String(user.email).toLowerCase());

// Reset kuota berikutnya: tengah malam WIB (UTC+7, tanpa DST).
function nextResetWIB(from = new Date()) {
  const shifted = new Date(from.getTime() + 7 * 3600 * 1000);
  const nextUtcMidnight = Date.UTC(
    shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() + 1);
  return new Date(nextUtcMidnight - 7 * 3600 * 1000);
}

function logAudit(action, detail, actor) {
  db.audit.unshift({
    id: crypto.randomUUID(),
    action: String(action || ''),
    detail: String(detail || ''),
    actor: actor ? String(actor).toLowerCase() : null,
    at: new Date().toISOString(),
  });
  db.audit = db.audit.slice(0, 100);
  persist();
}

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
  if (typeof user.customName !== 'string') user.customName = '';
  if (typeof user.customPicture !== 'string') user.customPicture = '';
  if (typeof user.googlePicture !== 'string') user.googlePicture = user.customPicture ? '' : (user.picture || '');
  if (typeof user.googleName !== 'string') user.googleName = '';
  if (typeof user.loginCount !== 'number') user.loginCount = Number(user.loginCount) || 0;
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
      customName: '',
      googleName: profile.name || '',
      picture: profile.picture || '',
      customPicture: '',
      googlePicture: profile.picture || '',
      plan: 'free',
      planExpiresAt: null,
      bonusLimit: 0,
      apiKeys: [],
      usage: { date: todayWIB(), count: 0, total: 0 },
      hits: {},
      createdAt: now,
      lastLoginAt: now,
      lastActiveAt: now,
      loginCount: 1,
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
    // Nama/foto custom pilihan user TIDAK ditimpa login Google lagi;
    // data Google disimpan terpisah supaya bisa balik kapan saja.
    if (profile.name) user.googleName = profile.name;
    if (profile.picture) user.googlePicture = profile.picture;
    user.name = user.customName || user.googleName || user.name || email.split('@')[0];
    user.picture = user.customPicture || user.googlePicture || '';
    user.lastLoginAt = now;
    user.lastActiveAt = now;
    user.loginCount = (user.loginCount || 0) + 1;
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
  user.lastActiveAt = new Date().toISOString();
  if (endpoint) user.hits[endpoint] = (user.hits[endpoint] || 0) + 1;
  const today = todayWIB();
  if (!db.dailySince) db.dailySince = today;
  db.daily[today] = (db.daily[today] || 0) + 1;
  // Pangkas catatan harian lama (>90 hari) supaya file tidak membengkak.
  const keys = Object.keys(db.daily);
  if (keys.length > 120) {
    keys.sort().slice(0, keys.length - 90).forEach((k) => delete db.daily[k]);
  }
  persist();
  return quotaOf(user);
}

function refundQuota(user, endpoint) {
  normalizeUser(user);
  const consumeDate = user.usage.date;
  if (consumeDate === todayWIB() && user.usage.count > 0) user.usage.count -= 1;
  if ((user.usage.total || 0) > 0) user.usage.total -= 1;
  if (endpoint && user.hits[endpoint] > 0) user.hits[endpoint] -= 1;
  if (consumeDate && db.daily[consumeDate] > 0) db.daily[consumeDate] -= 1;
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

/**
 * Ubah profil sendiri: nama custom, foto custom (data URI gambar kecil
 * hasil crop/resize di browser), atau balik ke foto Google.
 * Semua perubahan di-persist (dulu PATCH nama tidak tersimpan permanen).
 */
function updateProfile(user, input = {}) {
  normalizeUser(user);
  if (input.name !== undefined) {
    const name = String(input.name || '').trim();
    if (!name) throw new Error('Nama tidak boleh kosong');
    if (name.length > 60) throw new Error('Nama maksimal 60 karakter');
    user.customName = name;
    user.name = name;
  }
  if (input.resetPicture) {
    user.customPicture = '';
    user.picture = user.googlePicture || '';
  } else if (input.picture !== undefined) {
    const pic = String(input.picture || '');
    // Batas ~70rb karakter data URI (client resize 256x256 JPEG jauh
    // di bawah ini) supaya users.json tidak membengkak; JSON body
    // server sendiri dibatasi 100kb.
    if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(pic) || pic.length > 70000) {
      throw new Error('Foto harus gambar PNG/JPEG/WebP kecil (hasil crop di halaman profil)');
    }
    user.customPicture = pic;
    user.picture = pic;
  }
  persist();
  return user;
}

function publicUser(user, sessionInfo) {
  normalizeUser(user);
  const q = quotaOf(user);
  const resetAt = nextResetWIB();
  const expiresMs = user.planExpiresAt ? new Date(user.planExpiresAt).getTime() : null;
  return {
    id: user.id,
    email: user.email,
    name: user.customName || user.name,
    customName: user.customName || '',
    googleName: user.googleName || '',
    picture: user.customPicture || user.picture || user.googlePicture || '',
    googlePicture: user.googlePicture || '',
    hasCustomPicture: Boolean(user.customPicture),
    plan: q.plan,
    planLabel: PLANS[q.plan].label,
    planExpiresAt: user.planExpiresAt,
    planDaysLeft: expiresMs && q.plan !== 'free'
      ? Math.max(0, Math.ceil((expiresMs - Date.now()) / 86400000))
      : null,
    isOwner: isOwner(user),
    quota: {
      limit: q.limit, used: q.used, left: q.left, total: q.total,
      bonusLimit: user.bonusLimit || 0,
      resetAt: resetAt.toISOString(),
      secondsToReset: Math.max(0, Math.floor((resetAt.getTime() - Date.now()) / 1000)),
    },
    totalRequests: q.total,
    apiKeys: user.apiKeys.map((k) => ({ id: k.id, prefix: k.prefix, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt })),
    maxKeys: PLANS[q.plan].maxKeys,
    hits: user.hits || {},
    createdAt: user.createdAt,
    memberSince: user.createdAt,
    lastLoginAt: user.lastLoginAt,
    lastActiveAt: user.lastActiveAt || null,
    loginCount: user.loginCount || 0,
    session: sessionInfo || null,
  };
}

function applyPlan(email, plan, expires, actor) {
  const user = getByEmail(email);
  if (user) {
    user.plan = plan;
    user.planExpiresAt = expires;
  } else {
    const key = String(email).toLowerCase();
    db.pending[key] = { ...(db.pending[key] || {}), plan, planExpiresAt: expires };
  }
  logAudit('plan', `${String(email).toLowerCase()} -> ${plan}${expires ? ` s.d. ${expires.slice(0, 10)}` : ''}${user ? '' : ' (pending, belum login)'}`, actor);
  persist();
  return { email: String(email).toLowerCase(), plan, planExpiresAt: expires, pending: !user };
}

function setPlan(email, plan, months, actor) {
  if (!PLANS[plan]) throw new Error('Paket tidak dikenal');
  const user = getByEmail(email);
  const m = Math.min(36, Math.max(1, Number.parseInt(months, 10) || 1));
  const base = user && user.plan === plan && user.planExpiresAt && new Date(user.planExpiresAt) > new Date()
    ? new Date(user.planExpiresAt) : new Date();
  base.setMonth(base.getMonth() + m);
  const expires = plan === 'free' ? null : base.toISOString();
  return applyPlan(email, plan, expires, actor);
}

/** Paket durasi hari persis (checkout 7-90 hari), perpanjang dari sisa masa aktif bila paket sama. */
function setPlanDays(email, plan, days, actor) {
  if (!PLANS[plan]) throw new Error('Paket tidak dikenal');
  const user = getByEmail(email);
  const d = Math.min(3650, Math.max(1, Number.parseInt(days, 10) || 30));
  const base = user && user.plan === plan && user.planExpiresAt && new Date(user.planExpiresAt) > new Date()
    ? new Date(user.planExpiresAt) : new Date();
  const expires = plan === 'free' ? null : new Date(base.getTime() + d * 86400000).toISOString();
  return applyPlan(email, plan, expires, actor);
}

/** amount boleh negatif untuk mengurangi saldo limit (tidak sampai di bawah 0). */
function addBonus(email, amount, actor) {
  const raw = Number.parseInt(amount, 10);
  if (!Number.isFinite(raw) || raw === 0 || Math.abs(raw) > 100000) {
    throw new Error('Jumlah limit 1-100000 (negatif untuk mengurangi)');
  }
  const user = getByEmail(email);
  let bonusLimit;
  if (user) {
    normalizeUser(user);
    user.bonusLimit = Math.max(0, (user.bonusLimit || 0) + raw);
    bonusLimit = user.bonusLimit;
  } else {
    const key = String(email).toLowerCase();
    db.pending[key] = {
      ...(db.pending[key] || {}),
      bonusLimit: Math.max(0, (db.pending[key]?.bonusLimit || 0) + raw),
    };
    bonusLimit = db.pending[key].bonusLimit;
  }
  logAudit('limit', `${String(email).toLowerCase()} ${raw > 0 ? '+' : ''}${raw} limit (saldo ${bonusLimit})${user ? '' : ' (pending, belum login)'}`, actor);
  persist();
  return { email: String(email).toLowerCase(), added: raw, bonusLimit, pending: !user };
}

// Grafik 7 hari terakhir (WIB). Hari sebelum pencatatan dimulai =
// count null (belum tercatat), bukan 0 karangan.
function daily7() {
  const out = [];
  const now = Date.now();
  for (let i = 6; i >= 0; i -= 1) {
    const date = wibDateOf(new Date(now - i * 86400000));
    const recorded = Boolean(db.dailySince) && date >= db.dailySince;
    out.push({ date, count: recorded ? (db.daily[date] || 0) : null, recorded });
  }
  return out;
}

function stats() {
  const today = todayWIB();
  const byPlan = { free: 0, premium: 0, vip: 0 };
  let requestsToday = 0;
  let requestsTotal = 0;
  let newUsersToday = 0;
  let loginsToday = 0;
  let activeToday = 0;
  let bonusCirculating = 0;
  const endpointHits = {};
  for (const user of db.users) {
    normalizeUser(user);
    byPlan[effectivePlan(user)] += 1;
    if (user.usage.date === today) requestsToday += user.usage.count;
    requestsTotal += user.usage.total || 0;
    if (wibDateOf(user.createdAt) === today) newUsersToday += 1;
    if (wibDateOf(user.lastLoginAt) === today) loginsToday += 1;
    if (wibDateOf(user.lastActiveAt) === today
        || (user.usage.date === today && user.usage.count > 0)) activeToday += 1;
    bonusCirculating += user.bonusLimit || 0;
    for (const [ep, n] of Object.entries(user.hits || {})) endpointHits[ep] = (endpointHits[ep] || 0) + n;
  }
  const pendingList = Object.entries(db.pending).map(([email, grant]) => ({
    email,
    plan: grant.plan || 'free',
    planExpiresAt: grant.planExpiresAt || null,
    bonusLimit: grant.bonusLimit || 0,
  }));
  bonusCirculating += pendingList.reduce((sum, p) => sum + p.bonusLimit, 0);
  return {
    totalUsers: db.users.length,
    byPlan,
    pendingCount: pendingList.length,
    pending: pendingList,
    newUsersToday,
    loginsToday,
    activeToday,
    requestsToday,
    requestsTotal,
    bonusCirculating,
    daily7: daily7(),
    dailySince: db.dailySince,
    audit: db.audit.slice(0, 20),
    topEndpoints: Object.entries(endpointHits).sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([endpoint, hits]) => ({ endpoint, hits })),
    allEndpoints: Object.entries(endpointHits).sort((a, b) => b[1] - a[1])
      .map(([endpoint, hits]) => ({ endpoint, hits })),
    users: db.users.map((u) => publicUser(u)),
  };
}

module.exports = {
  normalizeUser,
  PLANS, upsertGoogleUser, getById, getByEmail, findByApiKey,
  consumeQuota, refundQuota, createKey, revokeKey, publicUser,
  updateProfile, setPlan, setPlanDays, addBonus, stats, isOwner, quotaOf,
  logAudit, daily7, todayWIB, nextResetWIB,
};
