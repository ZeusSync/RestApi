'use strict';
// Tahap 3: Canvas (SVG lokal), Stalker profil publik, Tools, AI Image.
// Semua kode sendiri. Sumber eksternal hanya API publik tanpa login/key:
// GitHub, Roblox, Telegram (og), Deezer, Spotify oEmbed, AI image, QRServer.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('../config/env');
const { scrapeUrl, isPrivateHost } = require('./scraperService');

const TIMEOUT_MS = 20000;
const UA = 'RevinzaAPI/2.3 (+https://revinzabotz.eu.cc)';

async function ambil(url, opsi = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opsi.timeoutMs || TIMEOUT_MS);
  try {
    return await fetch(url, { ...opsi, signal: ctrl.signal,
      headers: { 'User-Agent': UA, Accept: 'application/json', ...(opsi.headers || {}) } });
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'Timeout, sumbernya lambat/tidak merespons.'
      : `Gagal menghubungi sumber: ${e.message}`);
  } finally { clearTimeout(timer); }
}
async function ambilJson(url, opsi) {
  const res = await ambil(url, opsi);
  if (!res.ok) throw new Error(`Sumber membalas HTTP ${res.status}.`);
  try { return await res.json(); } catch { throw new Error('Sumber membalas data tidak valid.'); }
}
function cleanUsername(input, contoh) {
  let u = String(input || '').trim();
  u = u.replace(/^https?:\/\/[^/]+\/@?/i, '').replace(/^@/, '').split(/[/?#]/)[0];
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(u)) throw new Error(`isi parameter username yang valid, contoh: ${contoh}`);
  return u;
}
function publicUrl(input, contoh) {
  let url;
  try { url = new URL(String(input || '').trim()); } catch { throw new Error(`URL tidak valid. Contoh: ${contoh}`); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Hanya URL http/https yang didukung.');
  if (isPrivateHost(url.hostname)) throw new Error('Alamat lokal/privat tidak bisa diakses.');
  return url;
}

/* ---------------- Canvas SVG lokal ---------------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function wrapText(text, max) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = []; let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > max && line) { lines.push(line); line = w; }
    else line = (line + ' ' + w).trim();
  }
  if (line) lines.push(line);
  return lines.slice(0, 8);
}
function svgCard({ w = 1080, h = 1080, bg1 = '#1d1b4b', bg2 = '#7c3aed', title, lines, footer }) {
  const tspans = lines.map((l, i) =>
    `<tspan x="90" dy="${i === 0 ? 0 : 64}">${esc(l)}</tspan>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
    + `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">`
    + `<stop offset="0" stop-color="${bg1}"/><stop offset="1" stop-color="${bg2}"/></linearGradient></defs>`
    + `<rect width="${w}" height="${h}" fill="url(#g)"/>`
    + `<circle cx="${w - 140}" cy="150" r="190" fill="#ffffff" opacity="0.12"/>`
    + `<circle cx="110" cy="${h - 110}" r="150" fill="#ffffff" opacity="0.10"/>`
    + (title ? `<text x="90" y="170" font-family="Arial,Helvetica,sans-serif" font-size="44" font-weight="bold" fill="#fde68a">${esc(title)}</text>` : '')
    + `<text x="90" y="${title ? 300 : 240}" font-family="Arial,Helvetica,sans-serif" font-size="52" font-weight="bold" fill="#ffffff">${tspans}</text>`
    + `<text x="90" y="${h - 70}" font-family="Arial,Helvetica,sans-serif" font-size="34" fill="#e9d5ff">${esc(footer || 'Revinza API')}</text></svg>`;
}
function canvasResult(svg, extra = {}) {
  return { format: 'svg', width: 1080, height: 1080,
    image: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
    note: 'Gambar SVG dibuat lokal. Tambahkan &format=svg untuk respons gambar langsung.', ...extra };
}
function needText(v, name, max = 300) {
  const t = String(v || '').trim();
  if (!t) throw new Error(`isi parameter ${name}`);
  if (t.length > max) throw new Error(`parameter ${name} kepanjangan, maks ${max} karakter`);
  return t;
}
const canvasQuote = (q) => canvasResult(svgCard({
  title: 'QUOTE', lines: wrapText(`“${needText(q.text || q.q, 'text')}”`, 24),
  footer: q.author ? `— ${String(q.author).slice(0, 60)}` : 'Revinza API' }));
const canvasProfile = (q) => canvasResult(svgCard({
  bg1: '#082f49', bg2: '#0284c7', title: 'PROFILE',
  lines: [needText(q.name, 'name', 60), `@${cleanUsername(q.username, '?username=revinza')}`,
    ...wrapText(q.bio || '', 28).slice(0, 3)] }));
const canvasWelcome = (q) => canvasResult(svgCard({
  bg1: '#052e16', bg2: '#16a34a', title: 'WELCOME',
  lines: wrapText(`Selamat datang, ${needText(q.name, 'name', 60)}!`, 24),
  footer: q.group ? String(q.group).slice(0, 60) : 'Revinza API' }));
const canvasLyric = (q) => canvasResult(svgCard({
  bg1: '#111827', bg2: '#374151', title: needText(q.judul || q.title, 'judul', 60).toUpperCase(),
  lines: wrapText(needText(q.lirik || q.text, 'lirik', 500), 26),
  footer: q.artis ? String(q.artis).slice(0, 60) : 'Revinza API' }));
const canvasNowPlaying = (q) => canvasResult(svgCard({
  bg1: '#14532d', bg2: '#22c55e', title: 'NOW PLAYING',
  lines: wrapText(needText(q.title || q.judul, 'title', 80), 24),
  footer: q.artist || q.artis ? String(q.artist || q.artis).slice(0, 60) : 'Revinza API' }));
const canvasFakeCall = (q) => canvasResult(svgCard({
  w: 1080, h: 1080, bg1: '#0f172a', bg2: '#334155', title: 'PANGGILAN MASUK',
  lines: [needText(q.name, 'name', 60), String(q.duration || '00:00').slice(0, 12)],
  footer: 'Gambar generik buatan Revinza API' }));

/* ---------------- Stalker profil publik ---------------- */
async function stalkGithub(username) {
  const u = cleanUsername(username, '?username=ZeusSync');
  const d = await ambilJson(`https://api.github.com/users/${encodeURIComponent(u)}`);
  return { platform: 'github', username: d.login, name: d.name, bio: d.bio,
    avatar: d.avatar_url, url: d.html_url, followers: d.followers, following: d.following,
    publicRepos: d.public_repos, publicGists: d.public_gists, company: d.company,
    location: d.location, blog: d.blog || null, createdAt: d.created_at, type: d.type };
}
async function stalkRoblox(input) {
  const raw = String(input || '').trim();
  let id = /^\d+$/.test(raw) ? raw : null;
  if (!id) {
    const u = cleanUsername(raw, '?username=Builderman');
    const found = await ambilJson('https://users.roblox.com/v1/usernames/users', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usernames: [u], excludeBannedUsers: false }), timeoutMs: 45000 });
    if (!found.data?.length) throw new Error('User Roblox tidak ditemukan.');
    id = found.data[0].id;
  }
  const [user, avatar, friends, followers, following] = await Promise.all([
    ambilJson(`https://users.roblox.com/v1/users/${id}`),
    ambilJson(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${id}&size=420x420&format=Png`).catch(() => null),
    ambilJson(`https://friends.roblox.com/v1/users/${id}/friends/count`).catch(() => null),
    ambilJson(`https://friends.roblox.com/v1/users/${id}/followers/count`).catch(() => null),
    ambilJson(`https://friends.roblox.com/v1/users/${id}/followings/count`).catch(() => null),
  ]);
  return { platform: 'roblox', id: user.id, username: user.name, displayName: user.displayName,
    bio: user.description || null, createdAt: user.created, isBanned: user.isBanned,
    verified: user.hasVerifiedBadge, avatar: avatar?.data?.[0]?.imageUrl || null,
    friends: friends?.count ?? null, followers: followers?.count ?? null,
    following: following?.count ?? null, url: `https://www.roblox.com/users/${id}/profile` };
}
const decodeEntities = (s) => String(s || '')
  .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&amp;/g, '&');
const stripTags = (s) => decodeEntities(String(s || '')
  .replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/[ \t]+\n/g, '\n').trim();
function metaContent(html, prop) {
  const m = html.match(new RegExp(
    `<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']*)["']`, 'i'))
    || html.match(new RegExp(
      `<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${prop}["']`, 'i'));
  return m ? decodeEntities(m[1]).trim() : null;
}
// Nomor hanya bila pemiliknya sendiri menulisnya di bio/deskripsi publik.
// Nomor HP akun Telegram itu privat dan tidak ada di halaman t.me.
function publicPhone(text) {
  const m = String(text || '').match(/\+?\d[\d\s().-]{7,}\d/g) || [];
  for (const raw of m) {
    const digits = raw.replace(/\D/g, '');
    if (digits.length >= 9 && digits.length <= 15 && (raw.trim().startsWith('+') || digits.startsWith('0'))) {
      return raw.trim().replace(/[\s().-]+/g, '');
    }
  }
  return null;
}
// Musik profil (lagu yang dipasang di profil Telegram). Halaman publik
// t.me saat ini TIDAK menampilkannya (hanya tampil di aplikasi), jadi
// parser ini membaca penanda musik bila Telegram suatu saat
// menampilkannya publik; selain itu null, tidak mengarang lagu.
function profileMusic(html) {
  const block = html.match(/class="[^"]*(?:tgme_page_music|profile_music|tgme_music)[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
  const ogTitle = metaContent(html, 'og:audio:title') || metaContent(html, 'music:song');
  const ogArtist = metaContent(html, 'og:audio:artist') || metaContent(html, 'music:musician');
  const raw = block ? stripTags(block[1]).replace(/\s+/g, ' ').trim() : null;
  if (!raw && !ogTitle) return null;
  if (ogTitle) return { title: ogTitle, artist: ogArtist || null, raw: raw || ogTitle };
  const parts = raw.split(/\s+-\s+/).map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 3 && /^<unknown>$/i.test(parts[0])) {
    return { title: parts.slice(1, -1).join(' - '), artist: parts[parts.length - 1], raw };
  }
  if (parts.length === 2) return { title: parts[1], artist: parts[0], raw };
  return { title: raw, artist: null, raw };
}
async function stalkTelegram(username) {
  const u = cleanUsername(username, '?username=RevinzaHy');
  const res = await ambil(`https://t.me/${encodeURIComponent(u)}`,
    { headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36' } });
  if (!res.ok) throw new Error(`Telegram membalas HTTP ${res.status}.`);
  const html = await res.text();
  const title = metaContent(html, 'og:title');
  const avatar = metaContent(html, 'og:image');
  const ogDesc = metaContent(html, 'og:description');
  const descMatch = html.match(/class="tgme_page_description ?"[^>]*>([\s\S]*?)<\/div>/i);
  const pageBio = descMatch ? stripTags(descMatch[1]) : null;
  // og:description akun pribadi tanpa bio publik cuma kalimat generik Telegram.
  const generic = ogDesc && new RegExp(`^You can contact @${u} right away\\.?$`, 'i').test(ogDesc.trim());
  const bio = pageBio || (generic ? null : ogDesc) || null;
  const extraMatch = html.match(/class="tgme_page_extra ?"[^>]*>([\s\S]*?)<\/div>/i);
  const extra = extraMatch ? stripTags(extraMatch[1]) : null;
  const number = publicPhone(bio);
  const music = profileMusic(html);
  return { platform: 'telegram', username: u, title: title || null,
    bio, description: bio || ogDesc || null, avatar: avatar || null,
    extra: extra && extra !== `@${u}` ? extra : null,
    music, profileMusic: music,
    musicNote: music ? 'Musik profil diambil dari halaman publik Telegram.'
      : 'Musik profil tidak tampil di halaman publik t.me (hanya di aplikasi Telegram), jadi tidak bisa dideteksi dari stalk publik.',
    number, phone: number,
    note: number ? 'Nomor diambil dari bio publik pemilik akun.'
      : 'Nomor tidak publik: Telegram menyembunyikan nomor HP, hanya tampil bila pemilik menulisnya di bio.',
    url: `https://t.me/${u}` };
}
async function stalkTiktok(username) {
  const u = cleanUsername(username, '?username=tiktok');
  const json = await ambilJson(`https://www.tikwm.com/api/user/info?unique_id=${encodeURIComponent(u)}`);
  if (!json || json.code !== 0 || !json.data?.user) {
    throw new Error('Profil TikTok tidak ditemukan atau sumber menolak dari IP ini.');
  }
  const user = json.data.user; const stats = json.data.stats || {};
  return { platform: 'tiktok', username: user.uniqueId, nickname: user.nickname,
    bio: user.signature || null, avatar: user.avatarLarger || user.avatarMedium || null,
    verified: !!user.verified, followers: stats.followerCount ?? null,
    following: stats.followingCount ?? null, likes: stats.heartCount ?? null,
    videos: stats.videoCount ?? null, url: `https://www.tiktok.com/@${user.uniqueId}` };
}

/* ---------------- Tools ---------------- */
const toolsBase64 = (q) => {
  const text = needText(q.text || q.q, 'text', 2000);
  const mode = String(q.mode || 'encode').toLowerCase();
  if (mode === 'decode') return { mode, result: Buffer.from(text, 'base64').toString('utf8') };
  return { mode: 'encode', result: Buffer.from(text, 'utf8').toString('base64') };
};
const toolsHash = (q) => {
  const text = needText(q.text || q.q, 'text', 2000);
  const algo = ['md5', 'sha1', 'sha256', 'sha512'].includes(String(q.algo).toLowerCase())
    ? String(q.algo).toLowerCase() : 'sha256';
  return { algo, result: crypto.createHash(algo).update(text).digest('hex') };
};
const toolsUuid = () => ({ uuid: crypto.randomUUID() });
function toolsPassword(q) {
  const len = Math.min(64, Math.max(8, Number.parseInt(q.length, 10) || 16));
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%^&*';
  let out = '';
  for (let i = 0; i < len; i++) out += chars[crypto.randomInt(chars.length)];
  return { length: len, password: out };
}
const toolsQrcode = (q) => {
  const text = needText(q.text || q.q || q.url, 'text', 500);
  const size = Math.min(1000, Math.max(100, Number.parseInt(q.size, 10) || 300));
  return { text, size,
    image: `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&data=${encodeURIComponent(text)}` };
};
async function toolsWhois(q) {
  const domain = needText(q.domain || q.q, 'domain', 100).toLowerCase()
    .replace(/^https?:\/\//, '').split('/')[0];
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) throw new Error('isi parameter domain yang valid, contoh: ?domain=revinzabotz.eu.cc');
  let d;
  try { d = await ambilJson(`https://rdap.org/domain/${encodeURIComponent(domain)}`); }
  catch (e) {
    if (/\.(com|net)$/.test(domain)) {
      d = await ambilJson(`https://rdap.verisign.com/com/v1/domain/${encodeURIComponent(domain)}`);
    } else throw e;
  }
  return { domain: d.ldhName || domain, status: d.status || [],
    registrar: d.entities?.find((e) => e.roles?.includes('registrar'))?.vcardArray?.[1]
      ?.find((v) => v[0] === 'fn')?.[3] || null,
    events: (d.events || []).map((e) => ({ action: e.eventAction, date: e.eventDate })),
    nameservers: (d.nameservers || []).map((n) => n.ldhName) };
}

/* Shortlink milik sendiri: data/shortlinks.json */
let shortDb = { links: {} };
try {
  const parsed = JSON.parse(fs.readFileSync(config.shortlinksFile, 'utf8'));
  if (parsed && parsed.links) shortDb = parsed;
} catch { /* file belum ada */ }
function saveShort() {
  fs.mkdirSync(path.dirname(config.shortlinksFile), { recursive: true });
  const tmp = `${config.shortlinksFile}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(shortDb, null, 2));
  fs.renameSync(tmp, config.shortlinksFile);
}
function shortlinkCreate(body, base) {
  const url = publicUrl(body?.url, 'https://example.com');
  let code = String(body?.custom || '').trim().toLowerCase();
  if (code && !/^[a-z0-9-]{3,20}$/.test(code)) throw new Error('custom 3-20 karakter: huruf kecil, angka, strip');
  if (!code) code = crypto.randomBytes(4).toString('base64url').replace(/[-_]/g, '').slice(0, 6).toLowerCase();
  if (shortDb.links[code]) throw new Error('Kode shortlink sudah dipakai, pilih custom lain.');
  shortDb.links[code] = { url: url.href, clicks: 0, createdAt: new Date().toISOString(), lastClickAt: null };
  saveShort();
  return { code, shortUrl: `${base}/s/${code}`, url: url.href };
}
function shortlinkStats(code) {
  const link = shortDb.links[String(code || '').toLowerCase()];
  if (!link) throw new Error('Shortlink tidak ditemukan.');
  return { code: String(code).toLowerCase(), ...link };
}
function shortlinkResolve(code) {
  const link = shortDb.links[String(code || '').toLowerCase()];
  if (!link) return null;
  link.clicks += 1; link.lastClickAt = new Date().toISOString(); saveShort();
  return link.url;
}

/* ---------------- AI Image + search tambahan + download IG ---------------- */
function aiImage(q) {
  const prompt = needText(q.prompt || q.q || q.text, 'prompt', 500);
  const width = Math.min(1536, Math.max(256, Number.parseInt(q.width, 10) || 1024));
  const height = Math.min(1536, Math.max(256, Number.parseInt(q.height, 10) || 1024));
  const seed = Number.parseInt(q.seed, 10);
  const params = new URLSearchParams({ width, height, nologo: 'true' });
  if (Number.isFinite(seed)) params.set('seed', seed);
  return { prompt, width, height,
    image: `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?${params}`,
    note: 'Gambar dibuat AI Revinza saat URL dibuka; bisa butuh beberapa detik.' };
}
async function searchDeezer(q, limit) {
  const query = needText(q, 'q', 200);
  const n = Math.min(25, Math.max(1, Number.parseInt(limit, 10) || 10));
  const d = await ambilJson(`https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=${n}`);
  return { query, results: (d.data || []).map((t) => ({
    title: t.title, artist: t.artist?.name, album: t.album?.title,
    cover: t.album?.cover_xl || t.album?.cover_big || null,
    durationSeconds: t.duration, preview: t.preview || null, url: t.link })) };
}
async function spotifyInfo(input) {
  const url = publicUrl(input, 'https://open.spotify.com/track/xxxx');
  if (!/(^|\.)spotify\.com$/.test(url.hostname)) throw new Error('Link bukan Spotify.');
  const d = await ambilJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(url.href)}`);
  return { platform: 'spotify', title: d.title, thumbnail: d.thumbnail_url, url: url.href,
    embedHtml: d.html || null };
}
async function downloadInstagram(input) {
  const url = publicUrl(input, 'https://www.instagram.com/p/xxxx/');
  if (!/(^|\.)instagram\.com$/.test(url.hostname)) throw new Error('Link bukan Instagram.');
  const data = await scrapeUrl(url.href);
  const images = [...new Set([data.image, ...(data.images || [])].filter(Boolean))];
  const videos = [...new Set([data.video, ...(data.videos || [])].filter(Boolean))];
  if (!images.length && !videos.length) {
    throw new Error('Media Instagram tidak terbaca publik (mungkin private/login wall).');
  }
  return { platform: 'instagram', title: data.title || null,
    description: data.description || null, images, videos, url: url.href,
    note: 'Hanya media yang tampil publik di halaman; postingan private tidak bisa diambil.' };
}

module.exports = {
  canvasQuote, canvasProfile, canvasWelcome, canvasLyric, canvasNowPlaying, canvasFakeCall,
  stalkGithub, stalkRoblox, stalkTelegram, stalkTiktok,
  toolsBase64, toolsHash, toolsUuid, toolsPassword, toolsQrcode, toolsWhois,
  shortlinkCreate, shortlinkStats, shortlinkResolve,
  aiImage, searchDeezer, spotifyInfo, downloadInstagram,
};
