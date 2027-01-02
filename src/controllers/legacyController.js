'use strict';

const legacyService = require('../services/legacyService');
const agentService = require('../services/agentService');
const { scrapeUrl } = require('../services/scraperService');
const asyncHandler = require('../utils/asyncHandler');
const { sendLegacy, sendLegacyError } = require('../utils/response');

// Endpoint lama dipertahankan persis: path, parameter, dan bentuk respons
// { status, creator, result } sama seperti versi 1.

const maknalagu = asyncHandler(async (req, res) => {
  const q = req.query.q || req.query.text || '';
  if (!q) return sendLegacyError(res, 400, 'isi parameter q, contoh: /api/maknalagu?q=Danger Line');
  return sendLegacy(res, await legacyService.maknalagu(q));
});

const kacaurus = asyncHandler(async (req, res) => {
  const q = req.query.q || req.query.text || '';
  if (!q) return sendLegacyError(res, 400, 'isi parameter q, contoh: /api/kacaurus?q=pintu kecil di rumah nenek');
  return sendLegacy(res, await legacyService.kacaurus(q));
});

const ai = asyncHandler(async (req, res) => {
  const q = req.query.q || req.query.text || '';
  if (!q) return sendLegacyError(res, 400, 'isi parameter q');
  const jawaban = await legacyService.tanyaAI('Jawab dalam bahasa Indonesia: ' + q, 10);
  if (!jawaban) return sendLegacyError(res, 503, 'AI Revinza sedang limit/sibuk, coba lagi sebentar');
  return sendLegacy(res, { pertanyaan: q, jawaban });
});

const dangerline = (req, res) => sendLegacy(res, {
  judul: 'Danger Line',
  artis: 'Avenged Sevenfold',
  album: 'Nightmare',
  tahun: '2010',
  naskah: legacyService.NASKAH_DANGERLINE,
});

const tts = asyncHandler(async (req, res) => {
  const q = req.query.text || req.query.q || '';
  if (!q) return sendLegacyError(res, 400, 'isi parameter text');
  const audio = await legacyService.tts(q.slice(0, 3000), req.query.lang || 'id');
  res.set({
    'Content-Type': 'audio/mpeg',
    'Content-Length': audio.length,
    'Access-Control-Allow-Origin': '*',
  });
  return res.status(200).send(audio);
});

const scrape = asyncHandler(async (req, res) => {
  const url = req.query.url || req.query.q || '';
  if (!url) return sendLegacyError(res, 400, 'isi parameter url, contoh: /api/scrape?url=https://example.com');
  try { return sendLegacy(res, await scrapeUrl(url)); }
  catch (e) { return sendLegacyError(res, 422, e.message); }
});

const agent = asyncHandler(async (req, res) => {
  const q = req.body?.q || req.body?.pesan || req.query.q || req.query.text || '';
  const session = req.body?.session || req.query.session || 'default';
  if (!q) return sendLegacyError(res, 400, 'isi parameter q, contoh: /api/ai/agent?q=cuaca Padang&session=user1');
  try { return sendLegacy(res, await agentService.agent({ q, session })); }
  catch (e) { return sendLegacyError(res, 503, e.message); }
});

module.exports = { maknalagu, kacaurus, ai, agent, dangerline, tts, scrape };
