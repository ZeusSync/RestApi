'use strict';
// Tes tahap 3 Canvas/Stalker/Tools/AI Image/checkout, fetch di-mock.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'revinza-extra-'));
process.env.API_KEY = 'test-key-extra';
process.env.DATA_FILE = path.join(tmp, 'items.json');
process.env.USERS_FILE = path.join(tmp, 'users.json');
process.env.ORDERS_FILE = path.join(tmp, 'orders.json');
process.env.SHORTLINKS_FILE = path.join(tmp, 'shortlinks.json');
process.env.RATE_LIMIT_MAX = '1000';
process.env.DEV_LOGIN = '1';
process.env.OWNER_EMAILS = 'owner@revinza.local';

const request = require('supertest');
const createApp = require('../src/app');
const app = createApp();
const KEY = { 'x-api-key': 'test-key-extra' };
const realFetch = global.fetch;
const jsonRes = (body, status = 200) => ({
  ok: status >= 200 && status < 300, status, url: '',
  headers: { get: () => 'application/json' },
  json: async () => body, text: async () => JSON.stringify(body),
  arrayBuffer: async () => Buffer.from(JSON.stringify(body)),
});

before(() => {
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('api.github.com/users/')) return jsonRes({
      login: 'ZeusSync', name: 'Revinza', bio: 'dev', avatar_url: 'https://x/a.png',
      html_url: 'https://github.com/ZeusSync', followers: 3, following: 1,
      public_repos: 9, public_gists: 0, created_at: '2026-01-01T00:00:00Z', type: 'User' });
    if (u.includes('users.roblox.com/v1/usernames')) return jsonRes({ data: [{ id: 1, name: 'Roblox' }] });
    if (u.includes('users.roblox.com/v1/users/1')) return jsonRes({
      id: 1, name: 'Roblox', displayName: 'Roblox', description: 'hi',
      created: '2006-02-27T21:06:40.3Z', isBanned: false, hasVerifiedBadge: true });
    if (u.includes('thumbnails.roblox.com')) return jsonRes({ data: [{ imageUrl: 'https://x/r.png' }] });
    if (u.includes('friends.roblox.com')) return jsonRes({ count: 42 });
    if (u.includes('api.deezer.com')) return jsonRes({ data: [{
      title: 'Danger Line', artist: { name: 'A7X' }, album: { title: 'Nightmare', cover_xl: 'https://x/c.jpg' },
      duration: 328, preview: 'https://x/p.mp3', link: 'https://deezer.com/track/1' }] });
    if (u.includes('open.spotify.com/oembed')) return jsonRes({
      title: 'Never Gonna Give You Up', thumbnail_url: 'https://x/s.jpg', html: '<iframe></iframe>' });
    if (u.includes('rdap.org')) return jsonRes({
      ldhName: 'EXAMPLE.COM', status: ['active'],
      entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['fn', {}, 'text', 'Registrar X']]] }],
      events: [{ eventAction: 'registration', eventDate: '2020-01-01T00:00:00Z' }],
      nameservers: [{ ldhName: 'ns1.example.com' }] });
    if (u.includes('t.me/')) {
      const html = '<html><head><title>Telegram: Contact @RevinzaHy</title>'
        + '<meta property="og:title" content="Revinza">'
        + '<meta property="og:description" content="You can contact @RevinzaHy right away.">'
        + '<meta property="og:image" content="https://x/t.jpg"></head><body>'
        + '<div class="tgme_page_description">Dev bot WA<br/>WA +62 812-3456-7890</div>'
        + '<div class="tgme_page_extra">@RevinzaHy</div>'
        + '<div class="tgme_page_music">&lt;unknown&gt; - Where We Are - One Direction</div></body></html>';
      return { ok: true, status: 200, url: u, headers: { get: () => 'text/html' },
        text: async () => html, json: async () => { throw new Error('bukan json'); },
        arrayBuffer: async () => Buffer.from(html) };
    }
    throw new Error(`fetch tidak di-mock: ${u}`);
  };
});
after(() => { global.fetch = realFetch; fs.rmSync(tmp, { recursive: true, force: true }); });

test('canvas quote JSON + format svg langsung, tanpa key 401', async () => {
  const a = await request(app).get('/api/canvas/quote?text=halo%20dunia&author=Rev').set(KEY);
  assert.equal(a.status, 200);
  assert.match(a.body.result.image, /^data:image\/svg\+xml;base64,/);
  const b = await request(app).get('/api/v1/canvas/welcome?name=Rev&format=svg').set(KEY);
  assert.equal(b.status, 200);
  assert.match(b.headers['content-type'], /image\/svg/);
  const c = await request(app).get('/api/canvas/quote?text=x');
  assert.equal(c.status, 401);
  const d = await request(app).get('/api/canvas/quote').set(KEY);
  assert.equal(d.status, 400);
});

test('stalker github + roblox + telegram', async () => {
  const g = await request(app).get('/api/stalker/github?username=ZeusSync').set(KEY);
  assert.equal(g.status, 200); assert.equal(g.body.result.publicRepos, 9);
  const r = await request(app).get('/api/v1/stalker/roblox?username=Builderman').set(KEY);
  assert.equal(r.status, 200); assert.equal(r.body.data.followers, 42);
  const t = await request(app).get('/api/stalker/telegram?username=RevinzaHy').set(KEY);
  assert.equal(t.status, 200); assert.equal(t.body.result.avatar, 'https://x/t.jpg');
  assert.match(t.body.result.bio, /Dev bot WA/);
  assert.equal(t.body.result.number, '+6281234567890');
  assert.equal(t.body.result.phone, '+6281234567890');
  assert.equal(t.body.result.music.title, 'Where We Are');
  assert.equal(t.body.result.music.artist, 'One Direction');
  assert.equal(t.body.result.profileMusic.raw, '<unknown> - Where We Are - One Direction');
});

test('tools base64/hash/uuid/password/qrcode/whois', async () => {
  const b = await request(app).get('/api/tools/base64?text=halo').set(KEY);
  assert.equal(b.body.result.result, Buffer.from('halo').toString('base64'));
  const h = await request(app).get('/api/tools/hash?text=halo&algo=sha256').set(KEY);
  assert.match(h.body.result.result, /^[a-f0-9]{64}$/);
  const u = await request(app).get('/api/v1/tools/uuid').set(KEY);
  assert.match(u.body.data.uuid, /^[a-f0-9-]{36}$/);
  const p = await request(app).get('/api/tools/password?length=20').set(KEY);
  assert.equal(p.body.result.password.length, 20);
  const q = await request(app).get('/api/tools/qrcode?text=revinza').set(KEY);
  assert.match(q.body.result.image, /qrserver/);
  const w = await request(app).get('/api/tools/whois?domain=example.com').set(KEY);
  assert.equal(w.body.result.registrar, 'Registrar X');
});

test('shortlink buat + redirect + statistik', async () => {
  const c = await request(app).post('/api/tools/shortlink').set(KEY)
    .send({ url: 'https://example.com/halaman', custom: 'tes-rev' });
  assert.equal(c.status, 200);
  assert.match(c.body.result.shortUrl, /\/s\/tes-rev$/);
  const r = await request(app).get('/s/tes-rev');
  assert.equal(r.status, 302);
  assert.equal(r.headers.location, 'https://example.com/halaman');
  const s = await request(app).get('/api/tools/shortlink?code=tes-rev').set(KEY);
  assert.equal(s.body.result.clicks, 1);
  const bad = await request(app).post('/api/tools/shortlink').set(KEY)
    .send({ url: 'http://127.0.0.1/admin' });
  assert.equal(bad.status, 400);
});

test('ai image + deezer + spotify info', async () => {
  const a = await request(app).get('/api/ai/image?prompt=kucing%20lucu').set(KEY);
  assert.equal(a.status, 200);
  assert.match(a.body.result.image, /image\.pollinations\.ai/);
  const d = await request(app).get('/api/search/deezer?q=danger%20line').set(KEY);
  assert.equal(d.body.result.results[0].artist, 'A7X');
  const s = await request(app).get(
    `/api/search/spotify?url=${encodeURIComponent('https://open.spotify.com/track/abc')}`).set(KEY);
  assert.equal(s.body.result.title, 'Never Gonna Give You Up');
});

test('status + riwayat publik, checkout manual + owner paid', async () => {
  const st = await request(app).get('/api/status');
  assert.equal(st.status, 200); assert.equal(st.body.data.version, require('../package.json').version);
  const agent = request.agent(app);
  await agent.post('/auth/dev').send({ email: 'buyer@revinza.local', name: 'Buyer' });
  const order = await agent.post('/api/checkout').send({ type: 'limit', amount: 100 });
  assert.equal(order.status, 201);
  assert.equal(order.body.data.price, 2000);
  assert.equal(order.body.data.status, 'pending_manual');
  assert.equal(order.body.data.payment.automatic, false);
  const bad = await agent.post('/api/checkout').send({ type: 'limit', amount: 75 });
  assert.equal(bad.status, 400);
  const owner = request.agent(app);
  await owner.post('/auth/dev').send({ email: 'owner@revinza.local', name: 'Owner' });
  const paid = await owner.post(`/api/owner/orders/${order.body.data.id}/paid`);
  assert.equal(paid.status, 200);
  assert.equal(paid.body.data.status, 'paid');
  const mine = await agent.get('/api/orders');
  assert.equal(mine.body.data[0].status, 'paid');
  const me = await agent.get('/api/me');
  assert.equal(me.body.data.quota.bonusLimit, 100);
});
