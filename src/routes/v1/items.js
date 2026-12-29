'use strict';

const express = require('express');
const controller = require('../../controllers/itemController');
const validateItem = require('../../middleware/validateItem');

const router = express.Router();

router.get('/', controller.listItems);
router.post('/', validateItem(), controller.createItem);
router.get('/:id', controller.getItem);
router.put('/:id', validateItem(), controller.replaceItem);
router.patch('/:id', validateItem({ partial: true }), controller.updateItem);
router.delete('/:id', controller.deleteItem);

module.exports = router;
