'use strict';
// Parity endpoint: alias root, canvas baru, validasi, 503 jujur removebg.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.API_KEY = 'test-key-parity';
process.env.DATA_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'revinza-parity-')), 'items.json');
process.env.RATE_LIMIT_MAX = '1000';
delete process.env.REMOVE_BG_API_KEY;
delete process.env.REMOVEBG_API_KEY;

const request = require('supertest');
const app = require('../src/app')();
const KEY = { 'x-api-key': 'test-key-parity' };

test('alias root canvas ktj wajib key lalu 200', async () => {
  await request(app).get('/canvas/ktj?name=Rev').expect(401);
  const res = await request(app).get('/canvas/ktj?name=Rev&age=20').set(KEY).expect(200);
  assert.equal(res.body.status, true);
  assert.match(JSON.stringify(res.body.result), /data:image\/svg\+xml/);
});

test('canvas baru di /api dan /api/v1', async () => {
  for (const p of ['/api/canvas/cardisplay?car=Supra&price=Rp1M', '/api/v1/canvas/fakeff?username=Rev',
    '/api/canvas/igqc?text=halo', '/api/canvas/ttqc?username=rev&text=halo']) {
    const res = await request(app).get(p).set(KEY).expect(200);
    assert.match(JSON.stringify(res.body), /svg/);
  }
});

test('job lyricdev + status', async () => {
  const res = await request(app).get('/api/canvas/lyricdev?judul=Danger%20Line&lirik=hello').set(KEY).expect(200);
  const id = res.body.result.id || res.body.result.jobId;
  assert.ok(id, 'job id ada');
  await request(app).get(`/api/canvas/lyricdev/${id}`).set(KEY).expect(200);
  await request(app).get('/api/canvas/lyricdev/tidak-ada').set(KEY).expect(404);
});

test('removebg tanpa key provider 503 jujur', async () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6360000000020001e221bc330000000049454e44ae426082', 'hex');
  const res = await request(app).post('/api/tools/removebg').set(KEY)
    .attach('file', png, 'x.png').expect(503);
  assert.match(JSON.stringify(res.body), /REMOVE_BG|belum aktif/i);
});

test('validasi stalker ff/ml dan tempmail action', async () => {
  await request(app).get('/api/stalker/ff').set(KEY).expect(400);
  await request(app).get('/api/stalker/ml?id=123').set(KEY).expect(400);
  await request(app).get('/api/tools/tempmail?action=ngawur').set(KEY).expect(400);
});

test('katalog docs memuat endpoint parity', async () => {
  const res = await request(app).get('/api/docs').expect(200);
  const paths = res.body.data.endpoints.map((e) => e.path);
  for (const p of ['/api/download/ytdownload', '/api/search/templateviral', '/api/tools/tempmail',
    '/api/canvas/postig', '/api/stalker/instagram']) assert.ok(paths.includes(p), p);
  assert.ok(res.body.data.total >= 79);
});
