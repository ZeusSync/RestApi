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
