'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const config = require('../config/env');

/**
 * Penyimpanan item di file JSON (data/items.json).
 * Cukup untuk VPS/panel satu instance, tanpa database eksternal.
 * Tulis bersifat atomik (tmp + rename) dan diserialkan lewat antrean
 * supaya request bersamaan tidak saling menimpa.
 * Mau pindah ke PostgreSQL/MySQL nanti: ganti isi file ini saja,
 * controller tidak perlu berubah.
 */
let queue = Promise.resolve();

function enqueue(task) {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

async function readAll() {
  try {
    const raw = await fsp.readFile(config.dataFile, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    if (err instanceof SyntaxError) {
      // File korup: cadangkan, mulai dari kosong, jangan crash.
      const backup = `${config.dataFile}.corrupt-${Date.now()}`;
      await fsp.rename(config.dataFile, backup).catch(() => {});
      console.error(`[items] data korup, dicadangkan ke ${backup}`);
      return [];
    }
    throw err;
  }
}

async function writeAll(items) {
  await fsp.mkdir(path.dirname(config.dataFile), { recursive: true });
  const tmp = `${config.dataFile}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(items, null, 2));
  await fsp.rename(tmp, config.dataFile);
}

async function list({ page = 1, limit = 20, search = '', status = '' } = {}) {
  const items = await readAll();
  const q = String(search).toLowerCase();
  const filtered = items.filter((item) => {
    if (status && item.status !== status) return false;
    if (!q) return true;
    return item.title.toLowerCase().includes(q)
      || (item.description || '').toLowerCase().includes(q)
      || (item.tags || []).some((t) => t.includes(q));
  });
  filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const start = (page - 1) * limit;
  return {
    items: filtered.slice(start, start + limit),
    meta: { page, limit, total, totalPages },
  };
}

async function getById(id) {
  const items = await readAll();
  return items.find((item) => item.id === id) || null;
}

function create(data) {
  return enqueue(async () => {
    const items = await readAll();
    const now = new Date().toISOString();
    const item = {
      id: crypto.randomUUID(),
      title: data.title,
      description: data.description || '',
      tags: data.tags || [],
      status: data.status || 'active',
      createdAt: now,
      updatedAt: now,
    };
    items.push(item);
    await writeAll(items);
    return item;
  });
}

// PUT: ganti seluruh field (yang tidak dikirim kembali ke default).
function replace(id, data) {
  return enqueue(async () => {
    const items = await readAll();
    const index = items.findIndex((item) => item.id === id);
    if (index === -1) return null;
    items[index] = {
      ...items[index],
      title: data.title,
      description: data.description || '',
      tags: data.tags || [],
      status: data.status || 'active',
      updatedAt: new Date().toISOString(),
    };
    await writeAll(items);
    return items[index];
  });
}

// PATCH: ubah sebagian field saja.
function update(id, data) {
  return enqueue(async () => {
    const items = await readAll();
    const index = items.findIndex((item) => item.id === id);
    if (index === -1) return null;
    items[index] = { ...items[index], ...data, updatedAt: new Date().toISOString() };
    await writeAll(items);
    return items[index];
  });
}

function remove(id) {
  return enqueue(async () => {
    const items = await readAll();
    const index = items.findIndex((item) => item.id === id);
    if (index === -1) return null;
    const [deleted] = items.splice(index, 1);
    await writeAll(items);
    return deleted;
  });
}

// Pastikan folder data ada sejak boot (berguna di VPS/panel).
fs.mkdirSync(path.dirname(config.dataFile), { recursive: true });

module.exports = { list, getById, create, replace, update, remove };
