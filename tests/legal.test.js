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
