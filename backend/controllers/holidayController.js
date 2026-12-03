// backend/controllers/holidayController.js
const mongoose = require('mongoose');
const Holiday = require('../models/Holiday');
const WorkRequest = require('../models/WorkRequest');
const { dayStart, fail } = require('../utils/workforce');
const { body, validationResult, query } = require('express-validator');

const validateCreate = [
  body('name').isString().notEmpty().withMessage('Name is required'),
  body('date').isISO8601({ strict: true }).withMessage('Valid date is required'),
  body('location').optional().isString(),
  body('isOptional').optional().isBoolean(),
];

const validateUpdate = [
  body('name').optional().isString().notEmpty(),
  body('date').optional().isISO8601({ strict: true }),
  body('location').optional().isString(),
  body('isOptional').optional().isBoolean(),
];

const validateList = [
  query('from').optional().isISO8601({ strict: true }),
  query('to').optional().isISO8601({ strict: true }),
  query('location').optional().isString(),
];

const list = async (req, res) => {
  const { tenantId } = req.user;
  const { from, to, location = '' } = req.query;

  const q = { tenantId };
  if (from || to) {
    q.date = {};
    if (from) q.date.$gte = dayStart(from);
    if (to) {
      const t = dayStart(to);
      if (t) t.setHours(23, 59, 59, 999);
      q.date.$lte = t;
    }
  }
  if (req.user.role === 'Employee') {
    const employee = await require('../models/Employee').findOne({ tenantId, _id: req.user.employeeId }).select('location');
    q.location = { $in: ['', null, employee?.location || ''] };
  } else if (location) q.location = { $in: ['', null, location] };

  const rows = await Holiday.find(q).sort({ date: 1 });
  res.json(rows);
};

const create = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { tenantId } = req.user;
  const { name, date, location = '', isOptional = false } = req.body;

  const row = await Holiday.create({
    tenantId,
    name,
    date: dayStart(date),
    location,
    isOptional,
  });

  res.status(201).json(row);
};

const update = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { tenantId } = req.user;
  const { id } = req.params;
  const payload = Object.fromEntries(['name', 'date', 'location', 'isOptional'].filter(key => key in req.body).map(key => [key, req.body[key]]));
  if (payload.date) payload.date = dayStart(payload.date);

  const row = await mongoose.connection.transaction(async () => {
    const item = await Holiday.findOne({ _id:id, tenantId });
    if (!item) fail(404,'Holiday not found');
    item.set(payload);
    if (['date','location','isOptional'].some(field => item.isModified(field))) await requireUnused(tenantId,id);
    return item.save();
  });
  res.json(row);
};

async function requireUnused(tenantId, holidayId) {
  if (await WorkRequest.exists({ tenantId, holidayId, active:true })) {
    fail(409,'Employees have selected this holiday. Its date, location and optional status are locked.');
  }
}

const remove = async (req, res) => {
  const { tenantId } = req.user;
  const { id } = req.params;
  await mongoose.connection.transaction(async () => {
    await requireUnused(tenantId,id);
    const row = await Holiday.findOneAndDelete({ _id:id, tenantId });
    if (!row) fail(404,'Holiday not found');
  });
  res.json({ ok: true });
};

module.exports = {
  validateCreate,
  validateUpdate,
  validateList,
  list,
  create,
  update,
  remove,
};
