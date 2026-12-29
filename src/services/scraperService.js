'use strict';
// Scraper umum Revinza: ambil metadata + media + teks ringkas dari URL publik.
// Tanpa dependency: fetch bawaan Node >= 18, parsing regex ringan.
// Batas jujur: halaman butuh login / JS berat / anti-bot bisa gagal atau kosong.

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB HTML
const TIMEOUT_MS = 20000;
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 RevinzaBotz';

function isPrivateHost(host) {
  const h = String(host || '').toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
  }
  if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) return true;
  return false;
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ').trim();
}

function metaContent(html, keys) {
  for (const key of keys) {
    const re = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*>`, 'i');
    const tag = html.match(re)?.[0];
    if (tag) {
      const c = tag.match(/content=["']([^"']*)["']/i)?.[1];
      if (c) return decodeEntities(c);
    }
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${key}["']`, 'i');
    const c2 = html.match(re2)?.[1];
    if (c2) return decodeEntities(c2);
  }
  return null;
}

function absolutize(base, u) {
  if (!u) return null;
  try { return new URL(u, base).href; } catch { return null; }
}

function parseHtml(html, baseUrl) {
  const title = metaContent(html, ['og:title', 'twitter:title'])
    || decodeEntities(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || '') || null;
  const description = metaContent(html, ['og:description', 'description', 'twitter:description']);
  const image = absolutize(baseUrl, metaContent(html, ['og:image', 'twitter:image']) || '');
  const video = absolutize(baseUrl, metaContent(html, ['og:video', 'og:video:url', 'og:video:secure_url']) || '');
  const siteName = metaContent(html, ['og:site_name']);

  const images = [];
  const videos = [];
  for (const m of html.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)) {
    const u = absolutize(baseUrl, decodeEntities(m[1]));
    if (u && !u.startsWith('data:') && !images.includes(u)) images.push(u);
    if (images.length >= 10) break;
  }
  for (const m of html.matchAll(/<(?:video|source)[^>]+src=["']([^"']+)["']/gi)) {
    const u = absolutize(baseUrl, decodeEntities(m[1]));
    if (u && !videos.includes(u)) videos.push(u);
    if (videos.length >= 5) break;
  }
  if (image && !images.includes(image)) images.unshift(image);
  if (video && !videos.includes(video)) videos.unshift(video);

  const text = decodeEntities(
    html.replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  ).slice(0, 1000);

  return { title, description, siteName, image: images[0] || null, video: videos[0] || null, images, videos, text };
}

async function scrapeUrl(input) {
  let url;
  try { url = new URL(String(input || '').trim()); } catch { throw new Error('URL tidak valid. Contoh: scrape https://example.com'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Hanya URL http/https yang bisa di-scrape.');
  if (isPrivateHost(url.hostname)) throw new Error('Alamat lokal/privat tidak bisa di-scrape.');

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url.href, { signal: ctrl.signal, redirect: 'follow', headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,*/*' } });
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'Timeout, situsnya lambat/tidak merespons.' : `Gagal mengambil halaman: ${e.message}`);
  } finally { clearTimeout(timer); }

  const finalUrl = res.url || url.href;
  const contentType = res.headers.get('content-type') || '';
  if (!res.ok) throw new Error(`Situs membalas HTTP ${res.status}. Mungkin diblokir anti-bot atau butuh login.`);

  // URL langsung ke media
  if (/^image\//.test(contentType)) return { url: finalUrl, type: 'image', title: null, description: null, siteName: null, image: finalUrl, video: null, images: [finalUrl], videos: [], text: '' };
  if (/^video\//.test(contentType)) return { url: finalUrl, type: 'video', title: null, description: null, siteName: null, image: null, video: finalUrl, images: [], videos: [finalUrl], text: '' };
  if (!/text\/html|application\/xhtml|text\/plain/.test(contentType)) {
    return { url: finalUrl, type: contentType.split(';')[0] || 'unknown', title: null, description: null, siteName: null, image: null, video: null, images: [], videos: [], text: '' };
  }

  const buf = Buffer.from(await res.arrayBuffer());
  const html = buf.subarray(0, MAX_BYTES).toString('utf8');
  return { url: finalUrl, type: 'html', ...parseHtml(html, finalUrl) };
}

module.exports = { scrapeUrl, parseHtml, isPrivateHost };
