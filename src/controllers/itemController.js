'use strict';

const itemService = require('../services/itemService');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');

function parsePagination(query) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 20));
  return { page, limit };
}

// GET /api/v1/items?page=1&limit=20&search=kopi&status=active
const listItems = asyncHandler(async (req, res) => {
  const { page, limit } = parsePagination(req.query);
  const { items, meta } = await itemService.list({
    page,
    limit,
    search: req.query.search || '',
    status: req.query.status || '',
  });
  return sendSuccess(res, 200, 'Daftar item berhasil diambil', items, meta);
});

// GET /api/v1/items/:id
const getItem = asyncHandler(async (req, res) => {
  const item = await itemService.getById(req.params.id);
  if (!item) throw ApiError.notFound('Item tidak ditemukan');
  return sendSuccess(res, 200, 'Item berhasil diambil', item);
});

// POST /api/v1/items
const createItem = asyncHandler(async (req, res) => {
  const item = await itemService.create(req.validated);
  return sendSuccess(res, 201, 'Item berhasil dibuat', item);
});

// PUT /api/v1/items/:id  (ganti seluruh field)
const replaceItem = asyncHandler(async (req, res) => {
  const item = await itemService.replace(req.params.id, req.validated);
  if (!item) throw ApiError.notFound('Item tidak ditemukan');
  return sendSuccess(res, 200, 'Item berhasil diganti', item);
});

// PATCH /api/v1/items/:id  (ubah sebagian field)
const updateItem = asyncHandler(async (req, res) => {
  const item = await itemService.update(req.params.id, req.validated);
  if (!item) throw ApiError.notFound('Item tidak ditemukan');
  return sendSuccess(res, 200, 'Item berhasil diperbarui', item);
});

// DELETE /api/v1/items/:id
const deleteItem = asyncHandler(async (req, res) => {
  const item = await itemService.remove(req.params.id);
  if (!item) throw ApiError.notFound('Item tidak ditemukan');
  return sendSuccess(res, 200, 'Item berhasil dihapus', item);
});

module.exports = { listItems, getItem, createItem, replaceItem, updateItem, deleteItem };
