'use strict';
// Struktur order/checkout. Tanpa integrasi provider QRIS asli yang
// terverifikasi (webhook + verifikasi tanda tangan), order dibuat
// sebagai "pending_manual": user bayar manual (mis. QRIS owner) lalu
// owner konfirmasi dari panel. Env PAYMENT_PROVIDER/PAYMENT_API_KEY/
// MELDAPAY_APIKEY terisi saja TIDAK mengaktifkan otomatis — API
// provider tidak dikarang di sini. Aktivasi hanya setelah owner
// menandai paid.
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

function paymentStatus() {
  const providerConfigured = Boolean(
    (config.paymentProvider && config.paymentApiKey) || config.meldapayApiKey);
  return {
    // automatic baru true bila integrasi provider asli + webhook
    // terverifikasi sudah dipasang di kode. Saat ini belum, jadi
    // selalu false walaupun env terisi (jujur, tidak pura-pura QRIS).
    automatic: false,
    providerConfigured,
    provider: config.paymentProvider || (config.meldapayApiKey ? 'meldapay' : 'manual'),
    instructions: config.paymentInstructions
      || 'Bayar manual ke owner (QRIS/transfer), lalu owner konfirmasi dari panel. Order aktif setelah ditandai paid.',
  };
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
    const rawDays = Number.parseInt(input.days, 10);
    if (input.days !== undefined && (!Number.isFinite(rawDays) || rawDays < 7 || rawDays > 90)) {
      throw new Error('durasi paket 7-90 hari');
    }
    const days = Number.isFinite(rawDays) ? rawDays : 30;
    const per30 = userService.PLANS[type].price;
    const price = Math.max(500, Math.round((per30 * days / 30) / 500) * 500);
    return { type, amount: null, days, price };
  }
  throw new Error('type harus limit, premium, atau vip');
}

function createOrder(user, input) {
  const priced = priceFor(input);
  const pay = paymentStatus();
  const order = {
    id: 'rvz_' + crypto.randomBytes(8).toString('hex'),
    userId: user.id, email: user.email,
    ...priced,
    status: 'pending_manual',
    payment: {
      provider: pay.provider,
      automatic: pay.automatic,
      providerConfigured: pay.providerConfigured,
      instructions: pay.instructions,
    },
    createdAt: new Date().toISOString(), paidAt: null,
  };
  db.orders.push(order); persist();
  return order;
}
const getOrder = (id) => db.orders.find((o) => o.id === id) || null;
const ordersOf = (userId) => db.orders.filter((o) => o.userId === userId)
  .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
const ordersAll = () => [...db.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
const pendingOrders = () => ordersAll().filter((o) => o.status !== 'paid');

/** Owner menandai paid -> limit/paket benar-benar ditambah (durasi hari persis). */
function markPaid(id, actor) {
  const order = getOrder(id);
  if (!order) throw new Error('Order tidak ditemukan');
  if (order.status === 'paid') return order;
  order.status = 'paid'; order.paidAt = new Date().toISOString();
  if (order.type === 'limit') userService.addBonus(order.email, order.amount, actor);
  else userService.setPlanDays(order.email, order.type, order.days || 30, actor);
  userService.logAudit('order-paid',
    `${order.id} ${order.email} ${order.type}${order.amount ? ` +${order.amount} limit` : ` ${order.days} hari`} Rp${order.price}`,
    actor);
  persist();
  return order;
}
module.exports = {
  createOrder, getOrder, ordersOf, ordersAll, pendingOrders, markPaid, priceFor, paymentStatus,
};
