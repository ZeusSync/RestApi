'use strict';

// Logika endpoint lama (maknalagu, kacaurus, AI, TTS, dangerline).
// Dipindah apa adanya dari index.js versi 1 supaya perilakunya tidak berubah.

async function ambil(url, opsi = {}, timeout = 8000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), timeout);
  try {
    return await fetch(url, { ...opsi, signal: c.signal, headers: { 'User-Agent': 'Mozilla/5.0 RevinzaAPI/1.0', ...(opsi.headers || {}) } });
  } finally { clearTimeout(t); }
}

function bersihTeks(s) {
  return String(s || '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/[*_#>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const config = require('../config/env');

// Coba beberapa upstream AI gratis bergantian; null kalau semua gagal.
// POLLINATIONS_API_KEY opsional di .env: tanpa key, Pollinations membatasi
// 30 balasan/hari per IP jaringan; dengan key limit itu hilang.
async function tanyaAI(prompt, minPanjang = 40) {
  const kandidat = [
    async () => {
      const headers = config.pollinationsApiKey ? { Authorization: 'Bearer ' + config.pollinationsApiKey } : {};
      const r = await ambil('https://text.pollinations.ai/' + encodeURIComponent(prompt), { headers });
      const t = await r.text();
      if (!r.ok || /free limit|unlimited replies/i.test(t)) throw new Error('pollinations limit');
      return t;
    },
    async () => {
      const r = await ambil('https://api.siputzx.my.id/api/ai/gpt3?prompt=' + encodeURIComponent(prompt) + '&content=' + encodeURIComponent('Jawab dalam bahasa Indonesia.'));
      const j = await r.json();
      if (!j.status || !j.data) throw new Error('siputzx gagal');
      return typeof j.data === 'string' ? j.data : (j.data.response || j.data.result || '');
    },
    async () => {
      const r = await ambil('https://api.siputzx.my.id/api/ai/blackboxai?content=' + encodeURIComponent(prompt));
      const j = await r.json();
      if (!j.status || !j.data) throw new Error('blackbox gagal');
      return typeof j.data === 'string' ? j.data : (j.data.response || j.data.result || '');
    },
    async () => {
      const r = await ambil('https://api.ryzendesu.vip/api/ai/chatgpt?text=' + encodeURIComponent(prompt));
      const j = await r.json();
      const t = j.answer || j.result || j.response;
      if (!t) throw new Error('ryzendesu gagal');
      return t;
    },
  ];
  // Paralel: yang pertama berhasil dipakai, tidak menunggu upstream mati.
  try {
    return await Promise.any(kandidat.map(async (fn) => {
      const t = bersihTeks(await fn());
      if (t.length < minPanjang) throw new Error('jawaban terlalu pendek');
      return t;
    }));
  } catch (e) {
    console.error('[ai] semua upstream gagal:', (e.errors || []).map((x) => x.message).join('; '));
    return null;
  }
}

async function infoLagu(q) {
  try {
    const r = await ambil('https://itunes.apple.com/search?term=' + encodeURIComponent(q) + '&entity=song&limit=1', {}, 15000);
    const j = await r.json();
    const s = j.results && j.results[0];
    if (!s) return null;
    return {
      judul: s.trackName,
      artis: s.artistName,
      album: s.collectionName,
      tahun: s.releaseDate ? s.releaseDate.slice(0, 4) : null,
      genre: s.primaryGenreName,
      cover: s.artworkUrl100 ? s.artworkUrl100.replace('100x100', '600x600') : null,
    };
  } catch (e) { return null; }
}

const NASKAH_DANGERLINE = 'Apa rasanya berdiri di garis terakhir antara hidup dan mati, sambil mengingat orang yang menunggu kita pulang? Itulah kisah di balik Danger Line, lagu Avenged Sevenfold dari album Nightmare tahun dua ribu sepuluh. Album ini direkam di masa berat, ketika drummer mereka, Jimmy The Rev, meninggal di tengah proses rekaman. Lagu ini bercerita tentang seorang prajurit di garis depan. Senjatanya siap, wajahnya tegar, tapi jauh di dalam hati, ia tahu ini bisa jadi pertempuran terakhirnya. Ia tidak maju karena merasa paling berani. Ia maju demi keluarganya, terutama anak perempuannya, yang masih menunggu ayahnya pulang. Sampai akhirnya peluru itu datang. Ia terjatuh, terluka parah, dan sadar waktunya hampir habis. Di garis bahaya itu, ia meninggalkan rasa takutnya. Dulu ia tidak pernah menaruh harap pada Tuhan. Tapi di detik terakhir, ia justru berdoa, berharap ada yang mendengar, dan memohon satu hal: jangan lupakan aku. Danger Line bukan lagu tentang kemenangan perang. Ini kisah seorang ayah yang takut tidak bisa pulang. Kalau hari ini adalah hari terakhirmu, siapa yang paling ingin kamu temui?';

async function maknalagu(q) {
  const info = await infoLagu(q);
  const nama = info ? `${info.judul} dari ${info.artis}` : q;
  const prompt = `Buatkan naskah narasi bahasa Indonesia sekitar 130-170 kata tentang kisah dan makna lagu "${nama}". Gaya bercerita hangat seperti narator video pendek, tanpa judul, tanpa poin-poin, tanpa markdown, langsung paragraf narasi. Sebutkan album dan tahun rilisnya kalau tahu. Jangan mengarang lirik.`;
  let naskah = await tanyaAI(prompt);
  let sumber = 'ai';
  if (!naskah) {
    sumber = 'template';
    naskah = info
      ? `Pernah dengar lagu ${info.judul} dari ${info.artis}? Lagu ini ada di album ${info.album}${info.tahun ? ' yang rilis tahun ' + info.tahun : ''}. Di balik nadanya, lagu ini menyimpan cerita tentang perasaan yang sulit diucapkan dengan kata-kata biasa. Setiap baitnya seperti pengakuan jujur seseorang yang sedang berjuang dengan hidupnya, antara harapan untuk bertahan dan takut kehilangan orang yang ia sayangi. Itulah kenapa lagu ini terasa dekat bagi banyak pendengar: karena kita semua pernah ada di titik itu, berdiri di antara menyerah dan terus melangkah. Kalau kamu mendengarnya hari ini, bagian mana yang paling terasa seperti kisahmu sendiri?`
      : `Pernah dengar lagu ${q}? Di balik nadanya, lagu ini menyimpan cerita tentang perasaan yang sulit diucapkan dengan kata-kata biasa. Setiap baitnya seperti pengakuan jujur seseorang yang sedang berjuang dengan hidupnya, antara harapan untuk bertahan dan takut kehilangan orang yang ia sayangi. Itulah kenapa lagu seperti ini terasa dekat bagi banyak pendengar: karena kita semua pernah ada di titik itu, berdiri di antara menyerah dan terus melangkah. Kalau kamu mendengarnya hari ini, bagian mana yang paling terasa seperti kisahmu sendiri?`;
  }
  return { judul: info ? info.judul : q, artis: info ? info.artis : null, album: info ? info.album : null, tahun: info ? info.tahun : null, cover: info ? info.cover : null, naskah, sumber };
}

async function kacaurus(ide) {
  const prompt = `Buatkan naskah narasi cerita pendek bahasa Indonesia sekitar 110-150 kata dari ide ini: "${ide}". Gaya hangat dan menyentuh seperti video cerita figur balok, ada tokoh bernama, konflik kecil, dan akhir yang menghangatkan hati. Tanpa judul, tanpa poin-poin, tanpa markdown, langsung paragraf narasi. Akhiri dengan satu kalimat penutup yang berkesan.`;
  let naskah = await tanyaAI(prompt);
  let sumber = 'ai';
  if (!naskah) {
    sumber = 'template';
    naskah = `Di sebuah kampung kecil, hiduplah seorang anak bernama Dika yang menyimpan satu keinginan sederhana: ${ide}. Setiap hari ia memikirkannya sambil menatap langit sore dari teras rumah neneknya. Orang-orang bilang keinginan itu terlalu besar untuk anak sekecil dia, tapi Dika tidak pernah benar-benar menyerah. Ia menabung sedikit demi sedikit, membantu tetangga, dan belajar sabar menunggu waktunya. Sampai suatu sore, neneknya duduk di sampingnya dan berkata, yang penting bukan seberapa cepat keinginanmu tercapai, tapi seberapa tulus kamu menjaganya. Dika tersenyum. Ia sadar, perjalanan menuju keinginannya itulah hadiah yang sebenarnya.`;
  }
  return { ide, naskah, sumber };
}

// TTS bahasa Indonesia, teks panjang dipotong per kalimat lalu digabung.
function potongTeks(text, maks = 180) {
  const kalimat = text.match(/[^.!?]+[.!?]+|\S[^.!?]*$/g) || [text];
  const potongan = [];
  let kini = '';
  for (const k of kalimat) {
    const s = k.trim();
    if (!s) continue;
    if ((kini + ' ' + s).trim().length > maks) {
      if (kini) potongan.push(kini.trim());
      if (s.length > maks) {
        for (let i = 0; i < s.length; i += maks) potongan.push(s.slice(i, i + maks));
        kini = '';
      } else kini = s;
    } else kini = (kini + ' ' + s).trim();
  }
  if (kini) potongan.push(kini.trim());
  return potongan.slice(0, 20);
}

async function tts(text, lang = 'id') {
  const buffers = [];
  for (const p of potongTeks(text)) {
    const url = 'https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=' + encodeURIComponent(lang) + '&q=' + encodeURIComponent(p);
    const r = await ambil(url, {}, 30000);
    if (!r.ok) throw new Error('TTS gagal: ' + r.status);
    buffers.push(Buffer.from(await r.arrayBuffer()));
  }
  return Buffer.concat(buffers);
}

module.exports = { tanyaAI, maknalagu, kacaurus, tts, NASKAH_DANGERLINE };
