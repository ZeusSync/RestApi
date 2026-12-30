'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'revinza-auth-'));
process.env.API_KEY = 'master-key-tes';
process.env.DATA_FILE = path.join(tmp, 'items.json');
process.env.USERS_FILE = path.join(tmp, 'users.json');
process.env.SESSION_SECRET = 'secret-tes';
process.env.OWNER_EMAILS = 'owner@revinza.test';
process.env.DEV_LOGIN = '1';
process.env.REQUIRE_API_KEY = '1';
process.env.RATE_LIMIT_MAX = '1000';
process.env.FEATURES_FILE = path.join(tmp, 'features.json');
process.env.ORDERS_FILE = path.join(tmp, 'orders.json');
// Fitur eksternal sengaja belum dikonfigurasi: harus 503 jujur.
process.env.CF_API_TOKEN = '';
process.env.CF_ZONE_ID = '';
process.env.CF_ZONE_NAME = '';
process.env.PANEL_URL = '';
process.env.PANEL_PTLA = '';
process.env.PANEL_PTLC = '';
process.env.PAYMENT_PROVIDER = '';
process.env.PAYMENT_API_KEY = '';
process.env.MELDAPAY_APIKEY = '';
process.env.PANELFREE_AD_WAIT_SECONDS = '0';
process.env.INSTALLPANEL_ENABLED = '1';

const request = require('supertest');
const createApp = require('../src/app');
const app = createApp();

after(() => fs.rmSync(tmp, { recursive: true, force: true }));

let userCookie;
let userKey;

test('halaman dashboard/harga/profile/owner tersaji', async () => {
  for (const p of ['/dashboard', '/harga', '/profile', '/owner', '/login']) {
    const res = await request(app).get(p);
    assert.equal(res.status, 200, p);
    assert.match(res.text, /Revinza API/);
  }
});

test('/api/me tanpa login -> 401', async () => {
  const res = await request(app).get('/api/me');
  assert.equal(res.status, 401);
});

test('login dev membuat user + API key otomatis', async () => {
  const res = await request(app).post('/auth/dev').send({ email: 'user@revinza.test', name: 'User Tes' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.user.plan, 'free');
  assert.equal(res.body.data.user.quota.limit, 250);
  assert.match(res.body.data.createdKey, /^revinza_key/);
  userKey = res.body.data.createdKey;
  userCookie = res.headers['set-cookie'][0].split(';')[0];
});

test('key user bisa akses endpoint + header kuota', async () => {
  const res = await request(app).get('/api/v1/items').set('x-api-key', userKey);
  assert.equal(res.status, 200);
  assert.equal(res.headers['x-quota-limit'], '250');
  assert.equal(res.headers['x-quota-used'], '1');
  assert.equal(res.headers['x-quota-left'], '249');
});

test('request gagal kuotanya di-refund', async () => {
  const gagal = await request(app).get('/api/v1/items/tidak-ada').set('x-api-key', userKey);
  assert.equal(gagal.status, 404);
  const me = await request(app).get('/api/me').set('Cookie', userCookie);
  assert.equal(me.body.data.quota.used, 1);
});

test('tanpa key -> 401, master key tetap jalan tanpa kuota', async () => {
  assert.equal((await request(app).get('/api/v1/items')).status, 401);
  const res = await request(app).get('/api/v1/items').set('x-api-key', 'master-key-tes');
  assert.equal(res.status, 200);
  assert.equal(res.headers['x-quota-limit'], undefined);
});

test('free tidak bisa key custom dan maksimal 1 key', async () => {
  const custom = await request(app).post('/api/me/keys').set('Cookie', userCookie).send({ custom: 'keren' });
  assert.equal(custom.status, 400);
  const kedua = await request(app).post('/api/me/keys').set('Cookie', userCookie).send({});
  assert.equal(kedua.status, 400);
});

test('user biasa tidak bisa panel owner', async () => {
  const res = await request(app).get('/api/owner/stats').set('Cookie', userCookie);
  assert.equal(res.status, 403);
});

test('owner bisa atur paket + limit, kuota naik', async () => {
  const login = await request(app).post('/auth/dev').send({ email: 'owner@revinza.test', name: 'Owner' });
  const ownerCookie = login.headers['set-cookie'][0].split(';')[0];
  assert.equal(login.body.data.user.isOwner, true);
  assert.equal(login.body.data.user.plan, 'vip');

  const plan = await request(app).post('/api/owner/plan').set('Cookie', ownerCookie)
    .send({ email: 'user@revinza.test', plan: 'premium', months: 1 });
  assert.equal(plan.status, 200);

  const limit = await request(app).post('/api/owner/limit').set('Cookie', ownerCookie)
    .send({ email: 'user@revinza.test', amount: 50 });
  assert.equal(limit.status, 200);

  const me = await request(app).get('/api/me').set('Cookie', userCookie);
  assert.equal(me.body.data.plan, 'premium');
  assert.equal(me.body.data.quota.limit, 1050);

  const stats = await request(app).get('/api/owner/stats').set('Cookie', ownerCookie);
  assert.equal(stats.body.data.totalUsers, 2);
});

test('premium bisa buat key custom', async () => {
  const res = await request(app).post('/api/me/keys').set('Cookie', userCookie).send({ custom: 'botku' });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.key, 'revinza_botku');
  const pakai = await request(app).get('/api/dangerline?apikey=revinza_botku');
  assert.equal(pakai.status, 200);
  assert.equal(pakai.body.status, true);
});

test('cabut key -> key tidak bisa dipakai lagi', async () => {
  const me = await request(app).get('/api/me').set('Cookie', userCookie);
  const target = me.body.data.apiKeys.find((k) => k.prefix.startsWith('revinza_botku'));
  const res = await request(app).delete('/api/me/keys/' + target.id).set('Cookie', userCookie);
  assert.equal(res.status, 200);
  assert.equal((await request(app).get('/api/v1/items').set('x-api-key', 'revinza_botku')).status, 401);
});

test('TRY docs: sesi login bisa akses endpoint tanpa tempel key, kuota kepotong', async () => {
  const sebelum = await request(app).get('/api/me').set('Cookie', userCookie);
  const res = await request(app).get('/api/v1/items').set('Cookie', userCookie);
  assert.equal(res.status, 200);
  assert.equal(res.headers['x-quota-used'], String(sebelum.body.data.quota.used + 1));
  const legacy = await request(app).get('/api/dangerline').set('Cookie', userCookie);
  assert.equal(legacy.status, 200);
  assert.equal(legacy.body.status, true);
});

test('sesi dari origin lain ditolak, key salah tidak ditutupi sesi', async () => {
  const asing = await request(app).get('/api/v1/items')
    .set('Cookie', userCookie).set('Origin', 'https://situs-jahat.example');
  assert.equal(asing.status, 401);
  const salah = await request(app).get('/api/v1/items')
    .set('Cookie', userCookie).set('x-api-key', 'key-ngawur');
  assert.equal(salah.status, 401);
  assert.equal((await request(app).get('/api/dangerline')).status, 401);
});

test('record user bentuk lama tidak bikin endpoint 500, dongengline alias jalan', async () => {
  const userService = require('../src/services/userService');
  const lama = { id: 'lama', email: 'lama@revinza.test', plan: 'vip' };
  userService.normalizeUser(lama);
  assert.deepEqual(lama.apiKeys, []);
  assert.equal(userService.consumeQuota(lama, 'GET /api/dangerline').left, 9999);
  userService.refundQuota(lama, 'GET /api/dangerline');
  const res = await request(app).get('/api/dongengline').set('Cookie', userCookie);
  assert.equal(res.status, 200);
  assert.equal(res.body.result.judul, 'Danger Line');
});

test('cookie sesi rusak -> 401 bukan 500, alias getSession ada', async () => {
  const session = require('../src/services/sessionService');
  assert.equal(typeof session.getSession, 'function');
  for (const cookie of ['revinza_session=%E0%A4%A', 'revinza_session=ngawur', 'revinza_session=a.b']) {
    const res = await request(app).get('/api/me').set('Cookie', cookie);
    assert.equal(res.status, 401, cookie);
  }
  const me = await request(app).get('/api/me').set('Cookie', userCookie);
  assert.equal(me.status, 200);
  assert.ok(me.body.data.apiKeys.length >= 1);
});

/* ---------- dashboard/owner/checkout parity ---------- */
async function loginDev(email, name) {
  const res = await request(app).post('/auth/dev').send({ email, name: name || email });
  assert.equal(res.status, 200);
  return { res, cookie: res.headers['set-cookie'][0].split(';')[0] };
}

test('halaman beli/riwayat/system/installpanel/subdomain/panelfree tersaji', async () => {
  for (const p of ['/beli', '/riwayat', '/system', '/installpanel', '/subdomain', '/panelfree']) {
    const res = await request(app).get(p);
    assert.equal(res.status, 200, p);
    assert.match(res.text, /Revinza API/);
  }
});

test('/riwayat dan /system balas JSON bila Accept application/json', async () => {
  const r = await request(app).get('/riwayat').set('Accept', 'application/json');
  assert.equal(r.status, 200);
  assert.equal(typeof r.body.data.requestsTotal, 'number');
  assert.equal(r.body.data.daily7.length, 7);
  const s = await request(app).get('/system').set('Accept', 'application/json');
  assert.equal(s.status, 200);
  assert.equal(s.body.data.status, 'ok');
  assert.ok(s.body.data.totalEndpoints > 0);
  assert.ok(Array.isArray(s.body.data.endpoints));
  const info = await request(app).get('/api/system-info');
  assert.equal(info.status, 200);
  assert.ok(info.body.data.cpu.cores >= 1);
  assert.ok(info.body.data.memory.totalBytes > 0);
  assert.ok(info.body.data.runtime.node);
  assert.equal(info.body.data.hostname, undefined);
  assert.equal(JSON.stringify(info.body.data).includes('rootDir'), false);
});

test('profil: nama+foto custom persist dan tidak tertimpa login lagi', async () => {
  const pic = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
  const patch = await request(app).patch('/api/me').set('Cookie', userCookie)
    .send({ name: 'Nama Custom', picture: pic });
  assert.equal(patch.status, 200);
  assert.equal(patch.body.data.name, 'Nama Custom');
  assert.equal(patch.body.data.hasCustomPicture, true);
  assert.ok(patch.body.data.quota.resetAt);
  assert.ok(patch.body.data.quota.secondsToReset > 0);
  assert.ok(patch.body.data.memberSince);
  assert.ok(patch.body.data.session.expiresAt);
  assert.equal(typeof patch.body.data.planDaysLeft, 'number');

  const relogin = await loginDev('user@revinza.test', 'Nama Dari Google');
  assert.equal(relogin.res.body.data.user.name, 'Nama Custom');
  assert.equal(relogin.res.body.data.user.picture, pic);
  userCookie = relogin.cookie;

  const bad = await request(app).patch('/api/me').set('Cookie', userCookie)
    .send({ picture: 'https://example.com/foto.jpg' });
  assert.equal(bad.status, 400);
  const reset = await request(app).patch('/api/me').set('Cookie', userCookie)
    .send({ resetPicture: true });
  assert.equal(reset.status, 200);
  assert.equal(reset.body.data.hasCustomPicture, false);
});

test('checkout limit+paket: harga, pending_manual, owner paid menambah persis', async () => {
  const price = await request(app).get('/api/checkout/price?type=vip&days=7');
  assert.equal(price.body.data.price, 4500);
  const pay = await request(app).get('/api/payment-status');
  assert.equal(pay.body.data.automatic, false);

  const invalid = await request(app).post('/api/checkout').set('Cookie', userCookie)
    .send({ type: 'limit', amount: 75 });
  assert.equal(invalid.status, 400);
  const invalidDays = await request(app).post('/api/checkout').set('Cookie', userCookie)
    .send({ type: 'premium', days: 3 });
  assert.equal(invalidDays.status, 400);

  const before = await request(app).get('/api/me').set('Cookie', userCookie);
  const bonusBefore = before.body.data.quota.bonusLimit;
  const expiryBefore = new Date(before.body.data.planExpiresAt).getTime();

  const limitOrder = await request(app).post('/api/checkout').set('Cookie', userCookie)
    .send({ type: 'limit', amount: 500 });
  assert.equal(limitOrder.status, 201);
  assert.equal(limitOrder.body.data.price, 10000);
  assert.equal(limitOrder.body.data.status, 'pending_manual');
  assert.equal(limitOrder.body.data.payment.automatic, false);

  const planOrder = await request(app).post('/api/checkout').set('Cookie', userCookie)
    .send({ type: 'premium', days: 7 });
  assert.equal(planOrder.status, 201);

  const mine = await request(app).get('/api/orders').set('Cookie', userCookie);
  assert.ok(mine.body.data.some((o) => o.id === limitOrder.body.data.id));

  const owner = await loginDev('owner@revinza.test', 'Owner');
  const all = await request(app).get('/api/owner/orders').set('Cookie', owner.cookie);
  assert.ok(all.body.data.some((o) => o.id === planOrder.body.data.id));

  for (const id of [limitOrder.body.data.id, planOrder.body.data.id]) {
    const paid = await request(app).post(`/api/owner/orders/${id}/paid`).set('Cookie', owner.cookie);
    assert.equal(paid.status, 200);
    assert.equal(paid.body.data.status, 'paid');
  }
  const after = await request(app).get('/api/me').set('Cookie', userCookie);
  assert.equal(after.body.data.quota.bonusLimit, bonusBefore + 500);
  const diffDays = (new Date(after.body.data.planExpiresAt).getTime() - expiryBefore) / 86400000;
  assert.ok(Math.abs(diffDays - 7) < 0.01, `perpanjang harus 7 hari persis, dapat ${diffDays}`);
});

test('owner: limit negatif mengurangi, stats detail + audit + cabut ke Free', async () => {
  const owner = await loginDev('owner@revinza.test', 'Owner');
  const target = await loginDev('target@revinza.test', 'Target');

  await request(app).post('/api/owner/limit').set('Cookie', owner.cookie)
    .send({ email: 'target@revinza.test', amount: 100 });
  const reduced = await request(app).post('/api/owner/limit').set('Cookie', owner.cookie)
    .send({ email: 'target@revinza.test', amount: -40 });
  assert.equal(reduced.status, 200);
  assert.equal(reduced.body.data.bonusLimit, 60);
  const floor = await request(app).post('/api/owner/limit').set('Cookie', owner.cookie)
    .send({ email: 'target@revinza.test', amount: -9999 });
  assert.equal(floor.body.data.bonusLimit, 0);

  await request(app).post('/api/owner/plan').set('Cookie', owner.cookie)
    .send({ email: 'target@revinza.test', plan: 'premium', months: 1 });
  let meTarget = await request(app).get('/api/me').set('Cookie', target.cookie);
  assert.equal(meTarget.body.data.plan, 'premium');
  await request(app).post('/api/owner/plan').set('Cookie', owner.cookie)
    .send({ email: 'target@revinza.test', plan: 'free', months: 1 });
  meTarget = await request(app).get('/api/me').set('Cookie', target.cookie);
  assert.equal(meTarget.body.data.plan, 'free');
  assert.equal(meTarget.body.data.planExpiresAt, null);

  // pending email belum login tetap bisa dikasih grant
  const pending = await request(app).post('/api/owner/limit').set('Cookie', owner.cookie)
    .send({ email: 'belum-login@revinza.test', amount: 250 });
  assert.equal(pending.body.data.pending, true);

  const stats = await request(app).get('/api/owner/stats').set('Cookie', owner.cookie);
  const d = stats.body.data;
  assert.equal(d.daily7.length, 7);
  assert.equal(d.daily7[6].recorded, true);
  assert.ok(d.daily7[6].count > 0);
  assert.ok(d.newUsersToday >= 1);
  assert.ok(d.loginsToday >= 1);
  assert.ok(d.activeToday >= 1);
  assert.ok(d.pendingCount >= 1);
  assert.ok(d.bonusCirculating >= 250);
  assert.ok(d.audit.some((a) => a.action === 'order-paid'));
  assert.ok(d.audit.some((a) => a.action === 'limit'));
  assert.ok(d.audit.some((a) => a.action === 'plan'));
  assert.equal(typeof d.pendingOrders, 'number');
});

test('subdomain/panelfree belum dikonfigurasi -> 503 jujur, token tidak dipotong', async () => {
  assert.equal((await request(app).get('/api/subdomain/history')).status, 401);
  assert.equal((await request(app).get('/api/panelfree/status')).status, 401);
  assert.equal((await request(app).get('/api/installpanel/history')).status, 401);

  const hist = await request(app).get('/api/subdomain/history').set('Cookie', userCookie);
  assert.equal(hist.body.data.configured, false);
  const create = await request(app).post('/api/subdomain/create').set('Cookie', userCookie)
    .send({ label: 'botku', type: 'A', target: '203.0.113.10' });
  assert.equal(create.status, 503);

  const status = await request(app).get('/api/panelfree/status').set('Cookie', userCookie);
  assert.equal(status.body.data.configured, false);
  const tokensBefore = status.body.data.tokens;
  const panelCreate = await request(app).post('/api/panelfree/create').set('Cookie', userCookie)
    .send({ name: 'serverku' });
  assert.equal(panelCreate.status, 503);
  const power = await request(app).post('/api/panelfree/power').set('Cookie', userCookie)
    .send({ signal: 'start' });
  assert.equal(power.status, 503);
  const extend = await request(app).post('/api/panelfree/extend').set('Cookie', userCookie)
    .send({ days: 7 });
  assert.equal(extend.status, 503);
  const after = await request(app).get('/api/panelfree/status').set('Cookie', userCookie);
  assert.equal(after.body.data.tokens, tokensBefore);
});

test('panelfree token: ad claim + referral nyata lokal', async () => {
  const start = await request(app).post('/api/panelfree/token/ad/start').set('Cookie', userCookie);
  assert.equal(start.status, 200);
  const claim = await request(app).post('/api/panelfree/token/ad/claim').set('Cookie', userCookie)
    .send({ claimId: start.body.data.claimId });
  assert.equal(claim.status, 200);
  assert.ok(claim.body.data.tokens >= start.body.data.reward);
  const claimAgain = await request(app).post('/api/panelfree/token/ad/claim').set('Cookie', userCookie)
    .send({ claimId: start.body.data.claimId });
  assert.equal(claimAgain.status, 400);

  const inviter = await loginDev('inviter@revinza.test', 'Inviter');
  const ref = await request(app).get('/api/panelfree/referral').set('Cookie', inviter.cookie);
  assert.ok(ref.body.data.code);
  const self = await request(app).post('/api/panelfree/referral').set('Cookie', inviter.cookie)
    .send({ code: ref.body.data.code });
  assert.equal(self.status, 400);

  const newcomer = await loginDev('newcomer@revinza.test', 'Newcomer');
  const claimed = await request(app).post('/api/panelfree/referral').set('Cookie', newcomer.cookie)
    .send({ code: ref.body.data.code });
  assert.equal(claimed.status, 200);
  assert.equal(claimed.body.data.tokens, ref.body.data.reward);
  const inviterStatus = await request(app).get('/api/panelfree/status').set('Cookie', inviter.cookie);
  assert.equal(inviterStatus.body.data.tokens, ref.body.data.reward);
  assert.equal(inviterStatus.body.data.referralCount, 1);
  const double = await request(app).post('/api/panelfree/referral').set('Cookie', newcomer.cookie)
    .send({ code: ref.body.data.code });
  assert.equal(double.status, 400);

  const owner = await loginDev('owner@revinza.test', 'Owner');
  const adjust = await request(app).post('/api/panelfree/owner/token').set('Cookie', owner.cookie)
    .send({ email: 'newcomer@revinza.test', amount: 10 });
  assert.equal(adjust.status, 200);
  assert.equal(adjust.body.data.tokens, ref.body.data.reward + 10);
  const ownerList = await request(app).get('/api/panelfree/owner').set('Cookie', owner.cookie);
  assert.ok(ownerList.body.data.accounts.length >= 3);
});

test('installpanel: permintaan tersimpan, password ditolak', async () => {
  const hist = await request(app).get('/api/installpanel/history').set('Cookie', userCookie);
  assert.equal(hist.body.data.configured, true);
  const withPassword = await request(app).post('/api/installpanel/request').set('Cookie', userCookie)
    .send({ host: '203.0.113.10', username: 'root', password: 'jangan' });
  assert.equal(withPassword.status, 400);
  const created = await request(app).post('/api/installpanel/request').set('Cookie', userCookie)
    .send({ host: '203.0.113.10', username: 'root', port: 22, panelDomain: 'panel.example.com' });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.status, 'menunggu_owner');
  const after = await request(app).get('/api/installpanel/history').set('Cookie', userCookie);
  assert.ok(after.body.data.items.some((r) => r.id === created.body.data.id));
});
