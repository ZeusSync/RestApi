'use strict';

// Contoh pemakaian Revinza API v1 dengan fetch (Node.js 18+ / browser).
// Jalanin:  API_KEY=key-kamu node examples/fetch.js
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const API_KEY = process.env.API_KEY || 'ganti-dengan-key-acak-panjang';

async function api(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': API_KEY,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  console.log(method, path, res.status, JSON.stringify(json, null, 2));
  return json;
}

(async () => {
  await api('GET', '/api/v1/health');
  const dibuat = await api('POST', '/api/v1/items', {
    title: 'Catatan pertama',
    description: 'Dibuat lewat fetch',
    tags: ['umum'],
  });
  const id = dibuat.data.id;
  await api('GET', '/api/v1/items?page=1&limit=10');
  await api('GET', `/api/v1/items/${id}`);
  await api('PUT', `/api/v1/items/${id}`, { title: 'Catatan diganti total' });
  await api('PATCH', `/api/v1/items/${id}`, { status: 'inactive' });
  await api('DELETE', `/api/v1/items/${id}`);
})().catch((err) => {
  console.error('Gagal:', err.message);
  process.exit(1);
});
