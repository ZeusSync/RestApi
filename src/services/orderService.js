'use strict';
// Struktur order/checkout. Tanpa kredensial merchant di .env, order dibuat
// sebagai "pending_manual": user bayar manual (mis. QRIS owner) lalu owner
// konfirmasi dari panel. JANGAN pura-pura otomatis: aktivasi hanya terjadi
// setelah owner menandai paid, atau nanti setelah webhook provider asli
// (PAYMENT_PROVIDER + PAYMENT_API_KEY) dipasang dan diverifikasi.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config/env');
const userService = require('./userService');

let db = { orders: [] };
try {
  const parsed = JSON.parse(fs.readFileSync(config.ordersFile, 'utf8'));
  if (parsed && Array.isArray(parsed.orders)) db = parsed;
} catch { /* belum ada */ }
function persist() {
  fs.mkdirSync(path.dirname(config.ordersFile), { recursive: true });
  const tmp = `${config.ordersFile}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, config.ordersFile);
}

// Harga: limit Rp1.000/50 (kelipatan 50, maks 5.000); paket per 30 hari,
// durasi 7-90 hari dibulatkan ke Rp500 terdekat.
function priceFor(input) {
  const type = String(input?.type || '').toLowerCase();
  if (type === 'limit') {
    const amount = Number.parseInt(input.amount, 10);
    if (!Number.isFinite(amount) || amount % 50 !== 0 || amount < 50 || amount > 5000) {
      throw new Error('amount limit kelipatan 50, minimal 50, maksimal 5000');
    }
    return { type, amount, days: null, price: (amount / 50) * 1000 };
  }
  if (type === 'premium' || type === 'vip') {
    const days = Math.min(90, Math.max(7, Number.parseInt(input.days, 10) || 30));
    const per30 = userService.PLANS[type].price;
    const price = Math.round((per30 * days / 30) / 500) * 500;
    return { type, amount: null, days, price };
  }
  throw new Error('type harus limit, premium, atau vip');
}

function createOrder(user, input) {
  const priced = priceFor(input);
  const order = {
    id: 'rvz_' + crypto.randomBytes(8).toString('hex'),
    userId: user.id, email: user.email,
    ...priced,
    status: 'pending_manual',
    payment: {
      provider: config.paymentProvider || 'manual',
      automatic: false,
      instructions: config.paymentInstructions
        || 'Bayar manual ke owner (QRIS/transfer), lalu owner konfirmasi dari panel. Order aktif setelah ditandai paid.',
    },
    createdAt: new Date().toISOString(), paidAt: null,
  };
  db.orders.push(order); persist();
  return order;
}
const getOrder = (id) => db.orders.find((o) => o.id === id) || null;
const ordersOf = (userId) => db.orders.filter((o) => o.userId === userId)
  .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

/** Owner menandai paid -> limit/paket benar-benar ditambah. */
function markPaid(id) {
  const order = getOrder(id);
  if (!order) throw new Error('Order tidak ditemukan');
  if (order.status === 'paid') return order;
  order.status = 'paid'; order.paidAt = new Date().toISOString();
  if (order.type === 'limit') userService.addBonus(order.email, order.amount);
  else userService.setPlan(order.email, order.type, Math.max(1, Math.round(order.days / 30)));
  persist();
  return order;
}
module.exports = { createOrder, getOrder, ordersOf, markPaid, priceFor };
