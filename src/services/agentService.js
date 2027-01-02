'use strict';

// Agen AI Revinza: ngobrol ingat konteks (per session) + menjalankan tugas
// (hitung, cuaca, kurs, terjemah, cari web, waktu).
// Otak AI bebas provider, urutan:
//   1. OpenAI-compatible (9Router, OpenRouter, Groq, dll):
//      AGENT_AI_BASE_URL (contoh 9Router: http://127.0.0.1:20128/v1)
//      AGENT_AI_KEY, AGENT_AI_MODEL
//   2. Gemini: GEMINI_API_KEY (+ GEMINI_MODEL opsional)
//   3. Fallback gratis Pollinations (kualitas seadanya)

const fs = require('fs');
const path = require('path');
const config = require('../config/env');

// AGENT_AI_* dibaca segar dari .env root tiap request, supaya runner
// 9Router bisa menulis key setelah API jalan tanpa restart API.
function envSegar(nama) {
  if (process.env[nama]) return process.env[nama];
  try {
    const isi = fs.readFileSync(path.join(__dirname, '..', '..', '.env'), 'utf8');
    const m = isi.match(new RegExp('^' + nama + '=(.*)$', 'm'));
    return m ? m[1].trim() : '';
  } catch { return ''; }
}

const sessions = new Map(); // sessionId -> { history: [], updated: ts }
const SESSION_TTL = 6 * 3600 * 1000;

async function ambil(url, opsi = {}, timeout = 60000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), timeout);
  try {
    return await fetch(url, { ...opsi, signal: c.signal, headers: { 'User-Agent': 'RevinzaAPI-Agent/1.0', ...(opsi.headers || {}) } });
  } finally { clearTimeout(t); }
}

async function otakOpenAICompat(messages) {
  const base = (envSegar('AGENT_AI_BASE_URL') || config.agentAiBaseUrl || '').replace(/\/+$/, '');
  if (!base) return null;
  const r = await ambil(base + '/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...((envSegar('AGENT_AI_KEY') || config.agentAiKey) ? { Authorization: 'Bearer ' + (envSegar('AGENT_AI_KEY') || config.agentAiKey) } : {}),
    },
    body: JSON.stringify({
      model: envSegar('AGENT_AI_MODEL') || config.agentAiModel || 'auto',
      messages,
      temperature: 0.4,
    }),
  }, 90000);
  const j = await r.json().catch(() => null);
  const teks = j?.choices?.[0]?.message?.content;
  if (!r.ok || !teks) throw new Error(j?.error?.message || ('provider AI HTTP ' + r.status));
  return { jawaban: String(teks).trim(), provider: 'openai-compatible', model: j.model || envSegar('AGENT_AI_MODEL') || config.agentAiModel || 'auto' };
}

async function otakGemini(messages) {
  if (!config.geminiApiKey) return null;
  const model = config.geminiModel || 'gemini-2.5-flash';
  const prompt = messages.map((m) => `${m.role === 'system' ? 'Instruksi' : m.role === 'user' ? 'Pengguna' : 'Agen'}: ${m.content}`).join('\n\n');
  const r = await ambil(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${config.geminiApiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 8192 },
      }),
    }, 90000);
  const j = await r.json().catch(() => null);
  const teks = j?.candidates?.[0]?.content?.parts?.map((x) => x.text || '').join('').trim();
  if (!r.ok || !teks) throw new Error(j?.error?.message || ('Gemini HTTP ' + r.status));
  return { jawaban: teks, provider: 'gemini', model };
}

async function otakGratis(messages) {
  const prompt = messages.map((m) => m.content).join('\n\n');
  const headers = config.aiApiKey ? { Authorization: 'Bearer ' + config.aiApiKey } : {};
  const r = await ambil('https://text.pollinations.ai/' + encodeURIComponent(prompt.slice(0, 6000)), { headers }, 60000);
  const t = (await r.text()).trim();
  if (!r.ok || !t || /free limit|unlimited replies/i.test(t)) throw new Error('AI gratis sedang limit');
  return { jawaban: t, provider: 'pollinations', model: 'gratis' };
}

async function otakBlackbox(messages) {
  const prompt = messages.map((m) => m.content).join('\n\n');
  const r = await ambil('https://apiii-xrina.my.id/ai/blackbox-ai?text=' + encodeURIComponent(prompt.slice(0, 6000)), {}, 60000);
  const j = await r.json().catch(() => null);
  const teks = j?.data?.response || j?.result || j?.response;
  if (!r.ok || !teks) throw new Error('Blackbox HTTP ' + r.status);
  return { jawaban: String(teks).trim(), provider: 'blackbox', model: 'gratis' };
}

async function tanyaOtak(messages) {
  const errors = [];
  for (const fn of [otakOpenAICompat, otakGemini, otakBlackbox, otakGratis]) {
    try {
      const hasil = await fn(messages);
      if (hasil) return hasil;
    } catch (e) { errors.push(e.message); }
  }
  throw new Error('Semua provider AI gagal: ' + errors.join('; '));
}

// ---------- Tools ----------
function toolHitung(expr) {
  const clean = expr.replace(/,/g, '.').replace(/x/gi, '*').replace(/:/g, '/').trim();
  if (!/^[0-9+\-*/().\s%]+$/.test(clean)) return null;
  try {
    const val = Function('"use strict"; return (' + clean + ')')();
    if (typeof val !== 'number' || !isFinite(val)) return null;
    return `${expr.trim()} = ${Math.round(val * 1e10) / 1e10}`;
  } catch { return null; }
}

async function toolCuaca(kota) {
  const r = await ambil('https://wttr.in/' + encodeURIComponent(kota) + '?format=j1', { headers: { 'User-Agent': 'curl/8.0' } }, 20000);
  const j = await r.json().catch(() => null);
  const c = j?.current_condition?.[0];
  if (!c) throw new Error(`Kota "${kota}" tidak ditemukan`);
  const nama = j?.nearest_area?.[0]?.areaName?.[0]?.value || kota;
  const kondisi = c.weatherDesc?.[0]?.value || '';
  return `${nama}: ${kondisi}, suhu ${c.temp_C}°C (terasa ${c.FeelsLikeC}°C), kelembapan ${c.humidity}%, angin ${c.windspeedKmph} km/jam`;
}

async function toolKurs(kode) {
  const from = (kode || 'USD').toUpperCase();
  const r = await ambil('https://open.er-api.com/v6/latest/' + from, {}, 20000);
  const j = await r.json().catch(() => null);
  const idr = j?.rates?.IDR;
  if (!idr) throw new Error(`Mata uang "${from}" tidak dikenal`);
  return `1 ${from} = Rp${Math.round(idr).toLocaleString('id-ID')}`;
}

const LANG = { inggris: 'en', english: 'en', indonesia: 'id', arab: 'ar', jepang: 'ja', korea: 'ko', cina: 'zh-CN', mandarin: 'zh-CN', spanyol: 'es', prancis: 'fr', jerman: 'de', melayu: 'ms' };
async function toolTerjemah(teks, ke) {
  const target = LANG[ke.toLowerCase()] || 'en';
  const source = target === 'id' ? 'en' : 'id';
  try {
    const r = await ambil(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(teks)}&langpair=${source}|${target}`, {}, 20000);
    const j = await r.json().catch(() => null);
    const hasil = j?.responseData?.translatedText;
    if (hasil && !/QUERY LENGTH|INVALID/i.test(hasil)) return hasil;
    throw new Error('kosong');
  } catch {
    const { jawaban } = await tanyaOtak([
      { role: 'system', content: 'Kamu penerjemah. Balas HANYA hasil terjemahan, tanpa penjelasan.' },
      { role: 'user', content: `Terjemahkan ke bahasa ${ke}: "${teks}"` },
    ]);
    return jawaban.replace(/^"|"$/g, '');
  }
}

async function toolCari(query) {
  const r = await ambil('https://www.bing.com/search?q=' + encodeURIComponent(query) + '&cc=ID&setlang=id-ID',
    { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36' } }, 20000);
  const html = await r.text();
  const strip = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&apos;/g, "'").replace(/\s+/g, ' ').trim();
  const results = [];
  const re = /<li class="b_algo"[\s\S]*?<h2[^>]*><a[^>]*href="([^"]+)"[^>]*>(.*?)<\/a><\/h2>[\s\S]*?(?:<p[^>]*>(.*?)<\/p>)?/g;
  let m;
  while ((m = re.exec(html)) && results.length < 5) {
    let url = m[1].replace(/&amp;/g, '&');
    const u = url.match(/[?&]u=a1([^&]+)/);
    if (u) { try { url = Buffer.from(u[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); } catch {} }
    const judul = strip(m[2]);
    if (judul) results.push({ judul, cuplikan: strip(m[3]).slice(0, 200), url });
  }
  if (!results.length) throw new Error('Tidak ada hasil pencarian');
  return results;
}

function toolWaktu() {
  return new Date().toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long',
    year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }) + ' WIB';
}

const SISTEM =
  'Kamu adalah Agen AI Revinza, asisten pintar dari Revinza API. ' +
  'Jawab dalam bahasa pengguna (umumnya Bahasa Indonesia santai tapi sopan), singkat dan jelas. ' +
  'Kalau tidak tahu, bilang tidak tahu, jangan mengarang. ' +
  'Kamu bisa membantu hitung, cuaca, kurs, terjemah, cari web, dan waktu — ' +
  'pengguna cukup menulis misalnya "cuaca Padang", "hitung 12*8", "cari berita teknologi". ' +
  'Untuk kode: pertahankan struktur asli, jangan mengarang API, berikan kode lengkap dalam blok ```.';

async function agent({ q, session }) {
  const pesan = String(q || '').trim();
  if (!pesan) throw new Error('isi parameter q');
  const sid = String(session || 'default').slice(0, 100);

  if (/^(reset|lupa|hapus ingatan)$/i.test(pesan)) {
    sessions.delete(sid);
    return { jawaban: 'Ingatan obrolan sesi ini sudah dihapus.', tool: 'reset', session: sid };
  }

  let match;
  const toolHasil = async (tool, jawaban) => ({ jawaban, tool, session: sid });
  if ((match = pesan.match(/^hitung(?:kan)?\s+(.+)$/i))) {
    const hasil = toolHitung(match[1]);
    if (hasil) return toolHasil('hitung', hasil);
  }
  if (/^(jam berapa|tanggal berapa|hari apa|waktu sekarang)/i.test(pesan)) return toolHasil('waktu', toolWaktu());
  if ((match = pesan.match(/^cuaca(?:\s+di)?\s+(.+)$/i))) return toolHasil('cuaca', await toolCuaca(match[1].trim()));
  if ((match = pesan.match(/^kurs(?:\s+([a-z]{3}))?/i))) return toolHasil('kurs', await toolKurs(match[1]));
  if ((match = pesan.match(/^terjemah(?:kan)?\s+(.+?)\s+ke\s+(\w+)$/i))) return toolHasil('terjemah', await toolTerjemah(match[1], match[2]));
  if ((match = pesan.match(/^(?:cari|search|googling)\s+(.+)$/i))) {
    try {
      const hasil = await toolCari(match[1].trim());
      return { jawaban: hasil.map((x, i) => `${i + 1}. ${x.judul}\n${x.cuplikan}\n${x.url}`).join('\n\n'), hasil, tool: 'cari', session: sid };
    } catch { /* lanjut ke otak AI */ }
  }

  const now = Date.now();
  let s = sessions.get(sid);
  if (!s || now - s.updated > SESSION_TTL) { s = { history: [], updated: now }; sessions.set(sid, s); }
  const messages = [
    { role: 'system', content: SISTEM },
    ...s.history.slice(-10),
    { role: 'user', content: pesan.slice(0, 8000) },
  ];
  const { jawaban, provider, model } = await tanyaOtak(messages);
  s.history.push({ role: 'user', content: pesan.slice(0, 1000) });
  s.history.push({ role: 'assistant', content: jawaban.slice(0, 2000) });
  s.history = s.history.slice(-20);
  s.updated = now;
  return { jawaban, provider, model, session: sid };
}

module.exports = { agent, tanyaOtak, toolHitung, _sessions: sessions };
