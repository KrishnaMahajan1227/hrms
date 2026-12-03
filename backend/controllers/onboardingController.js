const { managerScope, fail } = require('../utils/workforce');
const { body, query, validationResult } = require('express-validator');
const OnboardingTask = require('../models/OnboardingTask');
const Employee = require('../models/Employee');
const User = require('../models/User');
const mongoose = require('mongoose');
const Candidate = require('../models/Candidate');
const Offer = require('../models/Offer');
const { provisionEmployee } = require('../utils/provisionEmployee');

const normalizeDate = (d) => {
  if (!d) return null;
  const x = new Date(d);
  if (isNaN(x)) return null;
  x.setHours(0,0,0,0);
  return x;
};

// ---------- seed default tasks on hire ----------
const seedDefaultTasksForHire = async ({ tenantId, employeeId, candidateId = null, createdBy, startDate, employeeUserId, session }) => {
  const base = startDate ? new Date(startDate) : new Date();
  base.setHours(0,0,0,0);

  const items = [
    { title: 'Submit Joining Forms',       category: 'HR',      dueOffset: 0, description: 'Aadhar/PAN/Bank/KYC' },
    { title: 'IT Account Setup',           category: 'IT',      dueOffset: 0, description: 'Email, SSO, VPN' },
    { title: 'Laptop & Assets Handover',   category: 'Admin',   dueOffset: 1, description: 'Laptop + accessories' },
    { title: 'Orientation with Manager',   category: 'Manager', dueOffset: 2, description: 'Team intro & plan' },
  ];

  const docs = items.map(i => ({
    tenantId,
    employeeId,
    candidateId,
    title: i.title,
    description: i.description,
    category: i.category,
    dueDate: new Date(base.getTime() + i.dueOffset * 86400000),
    status: 'Pending',
    assigneeUserId: i.category === 'HR' ? employeeUserId : null,
    createdBy,
  }));

  await OnboardingTask.bulkWrite(docs.map(doc => ({ updateOne: {
    filter: { tenantId, employeeId, title: doc.title },
    update: { $setOnInsert: doc }, upsert: true,
  } })), { session });
};

// ---------- validations ----------
const validateTaskUpsert = [
  body('employeeId').isMongoId(),
  body('title').isString().notEmpty(),
  body('description').optional().isString(),
  body('category').optional().isString(),
  body('dueDate').optional({ values: 'falsy' }).isISO8601(),
  body('status').optional().isIn(['Pending','Done']),
  body('assigneeUserId').optional({ values: 'falsy' }).isMongoId(),
  body('candidateId').optional({ values: 'falsy' }).isMongoId(),
];

const validateList = [
  query('employeeId').optional().isMongoId(),
  query('status').optional().isIn(['Pending','Done']),
];

const validateHire = [
  body('candidateId').optional({ values: 'falsy' }).isMongoId(),
  body('name').isString().notEmpty().withMessage('Name is required'),
  body('email').isEmail().withMessage('Valid email is required'),
  body('phone').optional().isString(),
  body('designation').optional().isString(),
  body('department').optional().isString(),
  body('location').optional().isString(),
  body('startDate').optional().isISO8601(),
  body('modules').optional().isArray().withMessage('Modules must be an array'),
];

// ---------- list / upsert / status / remove ----------
const list = async (req, res) => {
  const { tenantId, role, _id: userId } = req.user;
  const { employeeId, status } = req.query;

  const q = { tenantId };
  if (employeeId) q.employeeId = employeeId;
  if (role === 'Employee') {
    q.$or = [{ assigneeUserId: userId }];
    if (req.user.duty === 'IT operations') q.$or.push({ assigneeUserId: null, category: { $in: ['IT','Admin'] } });
  }
  if (status) q.status = status;

  const rows = await OnboardingTask.find({ $and: [q, await managerScope(req.user, true)] })
    .populate('employeeId', 'name')
    .populate('assigneeUserId', 'name email')
    .sort({ dueDate: 1, createdAt: -1 });

  res.json(rows);
};

const upsert = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { tenantId, _id: userId } = req.user;
  const { employeeId, candidateId, title, description, category, status, assigneeUserId, dueDate } = req.body;
  const employee = await Employee.findOne({ _id: employeeId, tenantId }).select('userId');
  if (!employee) return res.status(404).json({ message: 'Employee not found' });
  if (candidateId && !await Candidate.exists({_id:candidateId,tenantId})) return res.status(404).json({message:'Candidate not found'});
  if (assigneeUserId && !await User.exists({ _id: assigneeUserId, tenantId })) {
    return res.status(404).json({ message: 'Assignee not found' });
  }
  const payload = {
    employeeId, candidateId: candidateId || null, title, description, category, status,
    assigneeUserId: assigneeUserId || employee.userId || null,
    dueDate: dueDate ? normalizeDate(dueDate) : null,
  };

  const id = req.params.id;
  let doc;
  if (id) {
    doc = await OnboardingTask.findOneAndUpdate(
      { _id: id, tenantId },
      { $set: payload },
      { new: true }
    );
    if (!doc) return res.status(404).json({ message: 'Task not found' });
  } else {
    doc = await OnboardingTask.create({ ...payload, tenantId, createdBy: userId });
  }
  res.json(doc);
};

const setStatus = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { tenantId, role, _id: userId } = req.user;
  const { id } = req.params;
  const { status } = req.body;

  const q = { _id: id, tenantId };
  if (role === 'Employee') {
    q.$or = [{ assigneeUserId: userId }];
    if (req.user.duty === 'IT operations') q.$or.push({ assigneeUserId: null, category: { $in: ['IT','Admin'] } });
  }

  const set = { status };
  if (role === 'Employee' && req.user.duty === 'IT operations') set.assigneeUserId = userId;
  const doc = await OnboardingTask.findOneAndUpdate({ $and: [q, await managerScope(req.user)] }, { $set: set }, { new: true });
  if (!doc) return res.status(404).json({ message: 'Task not found or not permitted' });
  res.json(doc);
};

const remove = async (req, res) => {
  const { tenantId } = req.user;
  const { id } = req.params;

  const ok = await OnboardingTask.findOneAndDelete({ _id: id, tenantId });
  if (!ok) return res.status(404).json({ message: 'Task not found' });

  res.json({ ok: true });
};

// ---------- hire (create User + Employee + modules + seed tasks) ----------
const hire = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { tenantId } = req.user;
  const { candidateId, startDate } = req.body;
  const result = await mongoose.connection.transaction(async session => {
    const candidate = candidateId && await Candidate.findOne({ tenantId, _id: candidateId }).session(session);
    if (candidateId && !candidate) fail(404, 'Candidate not found');
    if (candidate && candidate.email.trim().toLowerCase() !== req.body.email.trim().toLowerCase()) {
      fail(409, 'Candidate email has changed');
    }
    const result = await provisionEmployee(req.user, { ...req.body, designation: req.body.designation || 'Employee',
      department: req.body.department || 'General', location: req.body.location || 'HQ' }, session, !!candidate);
    if (candidate && candidate.stage === 'Hired' && !result.temporaryPassword && candidate.hireCompleted) return result;
    const offer = candidate && !startDate && await Offer.findOne({ tenantId, candidateId, status: 'Accepted' }).sort({ createdAt: -1 }).session(session);
    await seedDefaultTasksForHire({ tenantId, employeeId: result.employee._id, employeeUserId: result.employee.userId,
      candidateId, createdBy: req.user._id, startDate: startDate || offer?.startDate, session });
    if (candidate) {
      candidate.stage = 'Hired';
      candidate.hireCompleted = true;
      await candidate.save({ session });
    }
    return result;
  });
  res.status(201).set('Cache-Control', 'no-store').json(result);
};

module.exports = {
  validateTaskUpsert,
  validateList,
  list,
  upsert,
  setStatus,
  remove,
  // hire flow
  validateHire,
  hire,
};
