'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.API_KEY = 'test-key-rahasia';
process.env.DATA_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'revinza-api-')), 'items.json');
process.env.RATE_LIMIT_MAX = '1000';

const request = require('supertest');
const createApp = require('../src/app');

const app = createApp();
const KEY = { 'x-api-key': 'test-key-rahasia' };
let itemId;

after(() => {
  fs.rmSync(path.dirname(process.env.DATA_FILE), { recursive: true, force: true });
});

test('GET /api/v1/health publik tanpa API key', async () => {
  const res = await request(app).get('/api/v1/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.status, 'ok');
});

test('tanpa API key ditolak 401', async () => {
  const res = await request(app).get('/api/v1/items');
  assert.equal(res.status, 401);
  assert.equal(res.body.success, false);
  assert.equal(res.body.error.code, 'UNAUTHORIZED');
});

test('API key salah ditolak 401', async () => {
  const res = await request(app).get('/api/v1/items').set('x-api-key', 'salah');
  assert.equal(res.status, 401);
});

test('POST /api/v1/items membuat item (201)', async () => {
  const res = await request(app)
    .post('/api/v1/items')
    .set(KEY)
    .send({ title: 'Catatan pertama', description: 'isi', tags: ['Umum'] });
  assert.equal(res.status, 201);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.title, 'Catatan pertama');
  assert.deepEqual(res.body.data.tags, ['umum']);
  assert.equal(res.body.data.status, 'active');
  itemId = res.body.data.id;
});

test('POST tanpa title ditolak 400', async () => {
  const res = await request(app).post('/api/v1/items').set(KEY).send({ description: 'x' });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'BAD_REQUEST');
});

test('GET /api/v1/items daftar + meta pagination', async () => {
  const res = await request(app).get('/api/v1/items?page=1&limit=10').set(KEY);
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 1);
  assert.equal(res.body.meta.total, 1);
});

test('GET /api/v1/items/:id', async () => {
  const res = await request(app).get(`/api/v1/items/${itemId}`).set(KEY);
  assert.equal(res.status, 200);
  assert.equal(res.body.data.id, itemId);
});

test('PUT mengganti seluruh field', async () => {
  const res = await request(app)
    .put(`/api/v1/items/${itemId}`)
    .set(KEY)
    .send({ title: 'Judul baru' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.title, 'Judul baru');
  assert.equal(res.body.data.description, '');
  assert.deepEqual(res.body.data.tags, []);
});

test('PATCH mengubah sebagian field', async () => {
  const res = await request(app)
    .patch(`/api/v1/items/${itemId}`)
    .set(KEY)
    .send({ status: 'inactive' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.title, 'Judul baru');
  assert.equal(res.body.data.status, 'inactive');
});

test('item tidak ada -> 404', async () => {
  const res = await request(app).get('/api/v1/items/tidak-ada').set(KEY);
  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, 'NOT_FOUND');
});

test('DELETE menghapus item', async () => {
  const res = await request(app).delete(`/api/v1/items/${itemId}`).set(KEY);
  assert.equal(res.status, 200);
  const cek = await request(app).get(`/api/v1/items/${itemId}`).set(KEY);
  assert.equal(cek.status, 404);
});

test('route tidak dikenal -> 404 JSON', async () => {
  const res = await request(app).get('/api/v1/ngawur').set(KEY);
  assert.equal(res.status, 404);
  assert.equal(res.body.success, false);
});

test('body JSON rusak -> 400 JSON', async () => {
  const res = await request(app)
    .post('/api/v1/items')
    .set(KEY)
    .set('Content-Type', 'application/json')
    .send('{rusak');
  assert.equal(res.status, 400);
});

test('endpoint lama /api/dangerline tetap format lama', async () => {
  const res = await request(app).get('/api/dangerline').set(KEY);
  assert.equal(res.status, 200);
  assert.equal(res.body.status, true);
  assert.equal(res.body.creator, 'Revinza');
  assert.equal(res.body.result.judul, 'Danger Line');
});

test('endpoint lama tanpa apikey -> 401 format lama', async () => {
  const res = await request(app).get('/api/dangerline');
  assert.equal(res.status, 401);
  assert.equal(res.body.status, false);
});

test('halaman dokumentasi / tetap ada', async () => {
  const res = await request(app).get('/');
  assert.equal(res.status, 200);
  assert.match(res.text, /Revinza API/);
});
