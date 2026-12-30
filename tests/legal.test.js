'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const createApp = require('../src/app');

const app = createApp();

test('GET /privacy 200 publik berisi kebijakan privasi', async () => {
  const res = await request(app).get('/privacy');
  assert.equal(res.status, 200);
  assert.match(res.text, /Kebijakan/);
  assert.match(res.text, /Login Google/);
  assert.match(res.text, /hash/);
  assert.match(res.text, /tidak dijual/);
  assert.match(res.text, /t\.me\/RevinzaHy/);
  assert.doesNotMatch(res.text, /@gmail\.com/);
});

test('GET /privacy-policy redirect ke /privacy', async () => {
  const res = await request(app).get('/privacy-policy');
  assert.equal(res.status, 301);
  assert.equal(res.headers.location, '/privacy');
});

test('GET /terms 200 publik berisi syarat layanan', async () => {
  const res = await request(app).get('/terms');
  assert.equal(res.status, 200);
  assert.match(res.text, /Syarat/);
  assert.match(res.text, /Kuota per paket/);
  assert.match(res.text, /manual/);
  assert.doesNotMatch(res.text, /@gmail\.com/);
});

const pkg = require('../package.json');

test('GET /api/docs 200 publik berisi katalog endpoint', async () => {
  const res = await request(app).get('/api/docs');
  assert.equal(res.status, 200);
  assert.equal(res.body.status, true);
  assert.ok(res.body.result.total > 0);
  assert.equal(res.body.data.total, res.body.result.total);
  assert.equal(res.body.result.endpoints.length, res.body.result.total);
  assert.ok(res.body.result.categories.length > 0);
  assert.equal(res.body.result.version, pkg.version);
});

test('GET /app 200 sama seperti dashboard', async () => {
  const res = await request(app).get('/app');
  assert.equal(res.status, 200);
  assert.match(res.text, /Dashboard/);
});

test('semua route halaman HTML 200, tidak ketelan 404 JSON', async () => {
  for (const p of ['/', '/docs', '/dashboard', '/harga', '/profile', '/owner', '/login', '/app']) {
    const res = await request(app).get(p);
    assert.equal(res.status, 200, p);
    assert.match(res.headers['content-type'], /text\/html/, p);
    assert.doesNotMatch(res.text, /tidak ditemukan/, p);
  }
});

test('GET /api/status data dan result sama, versi dari package.json', async () => {
  const res = await request(app).get('/api/status');
  assert.equal(res.status, 200);
  assert.equal(res.body.data.status, 'ok');
  assert.equal(res.body.result.status, 'ok');
  assert.equal(res.body.data.version, pkg.version);
  assert.equal(res.body.result.version, pkg.version);
});

test('GET /api/v1/health data dan result sama', async () => {
  const res = await request(app).get('/api/v1/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.data.status, 'ok');
  assert.equal(res.body.result.version, pkg.version);
});
