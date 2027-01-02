'use strict';
// Tes tahap 2 Download/Search dengan fetch di-mock (tanpa jaringan).
// Probe live terpisah dijalankan manual, hasilnya dilaporkan ke pemilik.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.API_KEY = 'test-key-media';
process.env.DATA_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'revinza-media-')), 'items.json');
process.env.RATE_LIMIT_MAX = '1000';

const request = require('supertest');
const createApp = require('../src/app');
const app = createApp();
const KEY = { 'x-api-key': 'test-key-media' };

const realFetch = global.fetch;
function jsonRes(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    url: '',
    headers: { get: () => 'application/json' },
    json: async () => body,
    text: async () => JSON.stringify(body),
    arrayBuffer: async () => Buffer.from(JSON.stringify(body)),
  };
}

before(() => {
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('tikwm.com/api/?')) {
      return jsonRes({ code: 0, data: {
        id: '123', title: 'Video tes', duration: 15,
        author: { unique_id: 'rev', nickname: 'Revinza', avatar: 'https://x/a.jpg' },
        cover: 'https://x/c.jpg', play: 'https://x/v.mp4', wmplay: 'https://x/wm.mp4',
        hdplay: 'https://x/hd.mp4', music: 'https://x/m.mp3',
        music_info: { title: 'Lagu', play_url: 'https://x/m.mp3' },
        digg_count: 10, comment_count: 2, share_count: 1, play_count: 99,
      } });
    }
    if (u.includes('tikwm.com/api/feed/search')) {
      return jsonRes({ code: 0, data: { videos: [{
        video_id: '456', title: 'Kucing', author: { unique_id: 'rev' },
        cover: 'https://x/c.jpg', play: '/video/media/play/456.mp4', duration: 9,
        digg_count: 5, comment_count: 1, play_count: 50,
      }] } });
    }
    if (u.includes('youtube.com/oembed')) {
      return jsonRes({ title: 'Video YT', author_name: 'Channel', author_url: 'https://youtube.com/@c' });
    }
    if (u.includes('youtube.com/results')) {
      const data = { contents: [{ videoRenderer: {
        videoId: 'dQw4w9WgXcQ',
        title: { runs: [{ text: 'Judul YT' }] },
        ownerText: { runs: [{ text: 'Channel' }] },
        lengthText: { simpleText: '3:33' },
        viewCountText: { simpleText: '1 jt x ditonton' },
        thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg' }] },
      } }] };
      const html = `<script>var ytInitialData = ${JSON.stringify(data)};</script>`;
      return { ok: true, status: 200, url: u, headers: { get: () => 'text/html' },
        text: async () => html, json: async () => { throw new Error('bukan json'); },
        arrayBuffer: async () => Buffer.from(html) };
    }
    if (u.includes('itunes.apple.com')) {
      return jsonRes({ resultCount: 1, results: [{
        trackName: 'Danger Line', artistName: 'Avenged Sevenfold', collectionName: 'Nightmare',
        primaryGenreName: 'Metal', trackTimeMillis: 329000,
        artworkUrl100: 'https://x/100x100bb.jpg', previewUrl: 'https://x/p.m4a',
        trackViewUrl: 'https://music.apple.com/x',
      }] });
    }
    if (u.includes('lrclib.net')) {
      return jsonRes([{ id: 1, trackName: 'Danger Line', artistName: 'Avenged Sevenfold',
        albumName: 'Nightmare', duration: 329, instrumental: false, plainLyrics: 'baris lirik' }]);
    }
    if (u.includes('wikipedia.org')) {
      return jsonRes({ query: { search: [{ title: 'Jakarta', snippet: 'Ibu kota <b>Indonesia</b>',
        wordcount: 100, timestamp: '2026-01-01T00:00:00Z' }] } });
    }
    if (u.includes('example.com')) {
      const html = '<html><head><title>Contoh</title>'
        + '<meta property="og:image" content="https://example.com/i.jpg">'
        + '<meta property="og:video" content="https://example.com/v.mp4"></head><body>isi</body></html>';
      return { ok: true, status: 200, url: u, headers: { get: () => 'text/html' },
        text: async () => html, json: async () => { throw new Error('bukan json'); },
        arrayBuffer: async () => Buffer.from(html) };
    }
    if (u.includes('youtubei/v1/player')) {
      return jsonRes({
        playabilityStatus: { status: 'OK' },
        videoDetails: { title: 'Judul YT', author: 'Channel', lengthSeconds: '213' },
        streamingData: { adaptiveFormats: [
          { mimeType: 'audio/webm; codecs="opus"', bitrate: 160000, contentLength: '3000000', url: 'https://x/audio.webm' },
          { mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 130000, contentLength: '3400000', url: 'https://x/audio.m4a' },
        ] },
      });
    }
    if (u.includes('x/audio.m4a')) {
      const buf = Buffer.from('fake-m4a-audio-full');
      return { ok: true, status: 200, url: u,
        headers: { get: (h) => ({ 'content-type': 'audio/mp4', 'content-length': String(buf.length) })[String(h).toLowerCase()] || null },
        body: new ReadableStream({ start(c) { c.enqueue(buf); c.close(); } }),
        text: async () => '', json: async () => ({}), arrayBuffer: async () => buf };
    }
    throw new Error(`fetch tidak di-mock: ${u}`);
  };
});

after(() => {
  global.fetch = realFetch;
  fs.rmSync(path.dirname(process.env.DATA_FILE), { recursive: true, force: true });
});

test('download tiktok legacy + v1', async () => {
  const url = encodeURIComponent('https://www.tiktok.com/@rev/video/123');
  const a = await request(app).get(`/api/download/tiktok?url=${url}`).set(KEY);
  assert.equal(a.status, 200);
  assert.equal(a.body.status, true);
  assert.equal(a.body.result.video, 'https://x/v.mp4');
  assert.equal(a.body.result.author.username, 'rev');
  const b = await request(app).get(`/api/v1/download/tiktok?url=${url}`).set(KEY);
  assert.equal(b.status, 200);
  assert.equal(b.body.data.audio, 'https://x/m.mp3');
});

test('download youtube metadata + audio full, video null jujur', async () => {
  const res = await request(app)
    .get(`/api/v1/download/youtube?url=${encodeURIComponent('https://youtu.be/dQw4w9WgXcQ')}`).set(KEY);
  assert.equal(res.status, 200);
  assert.equal(res.body.data.title, 'Judul YT');
  assert.match(res.body.data.thumbnail, /maxresdefault/);
  assert.equal(res.body.data.video, null);
  assert.equal(res.body.data.full, true);
  assert.match(res.body.data.audioUrl, /\/api\/download\/lagu\/audio\?id=dQw4w9WgXcQ&exp=\d+&sig=/);
  assert.equal(res.body.data.audio, res.body.data.audioUrl);
  assert.equal(res.body.data.durationSeconds, 213);
  assert.equal(res.body.data.mimeType, 'audio/mp4');
});

test('download media umum dari og tags', async () => {
  const res = await request(app)
    .get(`/api/download/media?url=${encodeURIComponent('https://example.com/post')}`).set(KEY);
  assert.equal(res.status, 200);
  assert.equal(res.body.result.image, 'https://example.com/i.jpg');
  assert.equal(res.body.result.video, 'https://example.com/v.mp4');
});

test('search youtube/lagu/lirik/wikipedia/tiktok', async () => {
  const yt = await request(app).get('/api/search/youtube?q=lofi').set(KEY);
  assert.equal(yt.body.result.results[0].id, 'dQw4w9WgXcQ');
  const lagu = await request(app).get('/api/v1/search/lagu?q=danger%20line').set(KEY);
  assert.equal(lagu.body.data.results[0].previewAudio, 'https://x/p.m4a');
  assert.match(lagu.body.data.results[0].cover, /600x600/);
  const lirik = await request(app).get('/api/search/lirik?q=danger%20line').set(KEY);
  assert.equal(lirik.body.result.results[0].lyrics, 'baris lirik');
  const wiki = await request(app).get('/api/v1/search/wikipedia?q=jakarta').set(KEY);
  assert.equal(wiki.body.data.results[0].title, 'Jakarta');
  assert.doesNotMatch(wiki.body.data.results[0].snippet, /<b>/);
  const tt = await request(app).get('/api/search/tiktok?q=kucing').set(KEY);
  assert.equal(tt.body.result.results[0].video, 'https://www.tikwm.com/video/media/play/456.mp4');
});

test('validasi: tanpa param 400, link salah platform 400, private host ditolak', async () => {
  assert.equal((await request(app).get('/api/download/tiktok').set(KEY)).status, 400);
  assert.equal((await request(app).get('/api/v1/search/youtube').set(KEY)).status, 400);
  const salah = await request(app)
    .get(`/api/download/tiktok?url=${encodeURIComponent('https://example.com/x')}`).set(KEY);
  assert.equal(salah.status, 400);
  const priv = await request(app)
    .get(`/api/download/media?url=${encodeURIComponent('http://127.0.0.1/admin')}`).set(KEY);
  assert.equal(priv.status, 400);
});

test('tanpa API key ditolak, ?apikey= legacy jalan', async () => {
  assert.equal((await request(app).get('/api/search/lagu?q=x')).status, 401);
  assert.equal((await request(app).get('/api/v1/search/lagu?q=x')).status, 401);
  const ok = await request(app).get('/api/search/lagu?q=danger&apikey=test-key-media');
  assert.equal(ok.status, 200);
});

test('play lagu full: JSON + stream proxy bertanda tangan', async () => {
  const res = await request(app).get('/api/download/lagu?q=judul%20yt').set(KEY);
  assert.equal(res.status, 200);
  assert.equal(res.body.result.full, true);
  assert.equal(res.body.result.durationSeconds, 213);
  assert.equal(res.body.result.mimeType, 'audio/mp4');
  const audioPath = new URL(res.body.result.audioUrl).pathname
    + new URL(res.body.result.audioUrl).search;
  const stream = await request(app).get(audioPath); // tanpa API key, tanda tangan menjaga
  assert.equal(stream.status, 200);
  assert.match(stream.headers['content-type'], /audio\/mp4/);
  assert.equal(Number(stream.headers['content-length']), Buffer.byteLength('fake-m4a-audio-full'));
  assert.equal(stream.headers['accept-ranges'], 'bytes');
  assert.equal(stream.body.toString(), 'fake-m4a-audio-full');
  const head = await request(app).head(audioPath);
  assert.equal(head.status, 200);
  assert.equal(Number(head.headers['content-length']), Buffer.byteLength('fake-m4a-audio-full'));
  const range = await request(app).get(audioPath).set('Range', 'bytes=0-3');
  assert.equal(range.status, 206);
  assert.equal(range.headers['content-range'], `bytes 0-3/${Buffer.byteLength('fake-m4a-audio-full')}`);
  assert.equal(range.body.toString(), 'fake');
  const palsu = await request(app).get('/api/download/lagu/audio?id=dQw4w9WgXcQ&exp=9999999999&sig=palsu');
  assert.equal(palsu.status, 403);
  const alias = await request(app).get('/api/play?q=judul%20yt').set(KEY);
  assert.equal(alias.status, 200);
});

test('cadangan downloader: buffer MP3 utuh terverifikasi, ukuran meleset ditolak', async () => {
  const playService = require('../src/services/playService');
  const mp3 = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(1024 * 1024, 7)]);
  const mockCadangan = global.fetch;
  try {
    global.fetch = async (url) => {
      const u = String(url);
      if (u.includes('/api/v2/ytmp3')) {
        return jsonRes({ success: true, title: 'Dear God', durationSeconds: 283,
          filesizeBytes: mp3.length, downloadUrl: 'https://x/dear-god.mp3' });
      }
      if (u.includes('x/dear-god.mp3')) {
        return { ok: true, status: 200, url: u,
          headers: { get: () => 'audio/mpeg' },
          text: async () => '', json: async () => ({}), arrayBuffer: async () => mp3 };
      }
      throw new Error(`fetch tidak di-mock: ${u}`);
    };
    const entry = await playService._audioFallback('2OCWBzou4FI');
    assert.equal(entry.mime, 'audio/mpeg');
    assert.equal(entry.buffer.length, mp3.length);
    assert.ok(entry.buffer.length > 1024 * 1024);
    assert.equal(entry.durationSeconds, 283);
    // Ukuran dijanjikan tidak cocok dengan buffer = tidak mengaku full.
    global.fetch = async (url) => {
      const u = String(url);
      if (u.includes('/api/v2/ytmp3')) {
        return jsonRes({ success: true, title: 'Dear God', durationSeconds: 283,
          filesizeBytes: mp3.length + 10, downloadUrl: 'https://x/dear-god.mp3' });
      }
      return { ok: true, status: 200, url: u,
        headers: { get: () => 'audio/mpeg' },
        text: async () => '', json: async () => ({}), arrayBuffer: async () => mp3 };
    };
    await assert.rejects(() => playService._audioFallback('2OCWBzou4FI'), /tidak terunduh utuh/);
  } finally {
    global.fetch = mockCadangan;
  }
});
