const { managerScope } = require('../utils/workforce');
// backend/controllers/performanceController.js
const { body, param, validationResult } = require('express-validator');
const mongoose = require('mongoose');

const Employee = require('../models/Employee');
const Goal = require('../models/Goal');
const goalFields = body => Object.fromEntries(['title','description','ownerType','ownerId','weight','progress','status','startDate','endDate','parentGoalId'].filter(k=>Object.hasOwn(body,k)).map(k=>[k,body[k]]));
const ReviewTemplate = require('../models/ReviewTemplate');
const ReviewCycle = require('../models/ReviewCycle');
const Review = require('../models/Review');
const AuditLog = require('../models/AuditLog');

/* ---------------- helpers ---------------- */
const ok = (x) => x !== undefined && x !== null && x !== '';

const assertValid = (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({ errors: errors.array() });
    return false;
  }
  return true;
};

const parseLocalYMD = (val) => {
  if (!ok(val)) return null;
  const d = new Date(val);
  if (isNaN(d)) return null;
  // normalize to local midnight (avoid UTC shift bugs)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
};

const firstPresent = (obj, keys) => {
  for (const k of keys) if (ok(obj?.[k])) return obj[k];
  return undefined;
};

const ensureDefaultTemplate = async (tenantId) => {
  const existing = await ReviewTemplate.findOne({ tenantId, active: true }).lean();
  if (existing) return existing;

  const def = await ReviewTemplate.create({
    tenantId,
    name: 'Default Template',
    active: true,
    sections: [
      {
        title: 'Core Competencies',
        questions: [
          { key: 'delivery',     label: 'Delivery & Reliability',  weight: 2 },
          { key: 'quality',      label: 'Quality of Work',         weight: 2 },
          { key: 'ownership',    label: 'Ownership & Initiative',  weight: 2 },
          { key: 'teamwork',     label: 'Teamwork & Collaboration',weight: 1 },
          { key: 'communication',label: 'Communication',           weight: 1 },
        ],
      },
    ],
  });
  return def.toObject();
};

const flatQuestions = (template) => {
  const qs = [];
  (template?.sections || []).forEach((sec) => (sec.questions || []).forEach((q) => qs.push(q)));
  return qs;
};

const weightedAverage = (ratings, questions) => {
  if (!Array.isArray(ratings) || !ratings.length) return null;
  const map = new Map(ratings.map((r) => [r.key, Number(r.score) || 0]));
  let wsum = 0;
  let w = 0;
  questions.forEach((q) => {
    const s = map.get(q.key);
    if (typeof s === 'number' && s > 0) {
      const wt = Number(q.weight || 1);
      wsum += s * wt;
      w += wt;
    }
  });
  return w > 0 ? Math.round((wsum / w) * 100) / 100 : null;
};

/* ---------------- validators ---------------- */
const vGoalCreate = [
  body('title').isString().notEmpty(),
  body('description').optional().isString(),
  body('ownerType').isIn(['Company', 'Team', 'Employee']),
  body('ownerId').optional().isMongoId(),
  body('weight').optional().isNumeric(),
  body('startDate').optional().isISO8601(),
  body('endDate').optional().isISO8601(),
];

const vGoalId = [param('id').isMongoId()];

// We accept date aliases in handler; templateId is optional (we auto-provide)
const vCycleCreate = [
  body('name').isString().notEmpty(),
  body('templateId').optional().isMongoId(),
];

const vCycleId = [param('id').isMongoId()];

const vGenerateReviews = [
  param('id').isMongoId(),
  body('employeeIds').isArray({ min: 1 }),
];

const vReviewId = [param('id').isMongoId()];
const vPeerAdd = [body('peerIds').isArray({ min: 1 })];

// was: body('ratings').isArray({ min: 1 })
const vSelfSubmit    = [ body('ratings').isArray(), body('comments').optional().isString() ];
const vManagerSubmit = [ body('ratings').isArray(), body('comments').optional().isString() ];
const vPeerSubmit    = [ body('ratings').isArray(), body('comments').optional().isString(), body('peerId').optional().isMongoId() ];


const vFinalize = [body('finalRating').isNumeric().custom((v) => v >= 1 && v <= 5), body('notes').optional().isString()];

/* ---------------- goals ---------------- */
const createGoal = async (req, res) => {
  if (!assertValid(req, res)) return;
  try {
    const { tenantId } = req.user;
    const g = await Goal.create({ ...goalFields(req.body), tenantId });
    res.status(201).json(g);
  } catch (e) {
    console.error('createGoal', e);
    res.status(500).json({ message: 'Server error' });
  }
};

const updateGoal = async (req, res) => {
  if (!assertValid(req, res)) return;
  try {
    const { tenantId } = req.user;
    const { id } = req.params;
    const g = await Goal.findOneAndUpdate({ _id: id, tenantId }, { $set: goalFields(req.body) }, { new: true, runValidators:true });
    if (!g) return res.status(404).json({ message: 'Goal not found' });
    res.json(g);
  } catch (e) {
    console.error('updateGoal', e);
    res.status(500).json({ message: 'Server error' });
  }
};

const listMyGoals = async (req, res) => {
  try {
    const { tenantId, employeeId } = req.user;
    if (!employeeId) return res.json([]);
    const rows = await Goal.find({
      tenantId,
      $or: [{ ownerType: 'Employee', ownerId: employeeId }, { ownerType: 'Company' }],
      status: 'Active',
    }).sort({ createdAt: -1 });
    res.json(rows);
  } catch (e) {
    console.error('listMyGoals', e);
    res.status(500).json({ message: 'Server error' });
  }
};

const listGoals = async (req, res) => {
  try {
    const { tenantId } = req.user;
    const { ownerType, ownerId } = req.query || {};
    const q = { tenantId };
    if (ok(ownerType)) q.ownerType = ownerType;
    if (ok(ownerId)) q.ownerId = ownerId;
    const rows = await Goal.find(q).sort({ createdAt: -1 });
    res.json(rows);
  } catch (e) {
    console.error('listGoals', e);
    res.status(500).json({ message: 'Server error' });
  }
};

/* ---------------- cycles ---------------- */
const createCycle = async (req, res) => {
  if (!assertValid(req, res)) return;
  try {
    const { tenantId, _id: userId } = req.user;

    const startRaw = firstPresent(req.body, ['periodStart', 'start', 'startDate']);
    const endRaw = firstPresent(req.body, ['periodEnd', 'end', 'endDate']);

    const periodStart = parseLocalYMD(startRaw);
    const periodEnd = parseLocalYMD(endRaw);

    if (!periodStart || !periodEnd) {
      return res.status(400).json({
        message: 'periodStart/periodEnd (or start/startDate and end/endDate) are required and must be valid dates',
      });
    }
    if (periodStart > periodEnd) {
      return res.status(400).json({ message: 'periodEnd must be after periodStart' });
    }

    // Template: use provided or create/find default
    let templateId = req.body.templateId;
    if (templateId && !await ReviewTemplate.exists({_id:templateId,tenantId})) return res.status(400).json({message:'Unknown review template'});
    if (!templateId) {
      const t = await ensureDefaultTemplate(tenantId);
      templateId = t._id;
    }

    const cycle = await ReviewCycle.create({
      tenantId,
      name: String(req.body.name || '').trim(),
      periodStart,
      periodEnd,
      templateId,
      status: 'Draft',
    });

    await new AuditLog({
      tenantId,
      userId,
      action: 'created review cycle',
      details: { cycleId: cycle._id },
    }).save();

    res.status(201).json(cycle);
  } catch (e) {
    console.error('createCycle', e);
    res.status(500).json({ message: 'Server error' });
  }
};

const listCycles = async (req, res) => {
  try {
    const { tenantId } = req.user;
    const rows = await ReviewCycle.find({ tenantId }).sort({ createdAt: -1 }).lean();
    res.json(rows);
  } catch (e) {
    console.error('listCycles', e);
    res.status(500).json({ message: 'Server error' });
  }
};

const openCycle = async (req, res) => {
  if (!assertValid(req, res)) return;
  try {
    const { tenantId, _id: userId } = req.user;
    const { id } = req.params;

    const cycle = await ReviewCycle.findOneAndUpdate(
      { _id: id, tenantId, status: 'Draft' },
      { $set: { status: 'Open' } },
      { new: true }
    );
    if (!cycle) return res.status(400).json({ message: 'Cycle not in Draft' });

    await new AuditLog({
      tenantId,
      userId,
      action: 'opened review cycle',
      details: { cycleId: id },
    }).save();

    res.json(cycle);
  } catch (e) {
    console.error('openCycle', e);
    res.status(500).json({ message: 'Server error' });
  }
};

const moveToCalibration = async (req, res) => {
  if (!assertValid(req, res)) return;
  try {
    const { tenantId, _id: userId } = req.user;
    const { id } = req.params;

    const cycle = await ReviewCycle.findOneAndUpdate(
      { _id: id, tenantId, status: 'Open' },
      { $set: { status: 'Calibration' } },
      { new: true }
    );
    if (!cycle) return res.status(400).json({ message: 'Cycle not in Open' });

    await new AuditLog({
      tenantId,
      userId,
      action: 'moved review cycle to calibration',
      details: { cycleId: id },
    }).save();

    res.json(cycle);
  } catch (e) {
    console.error('moveToCalibration', e);
    res.status(500).json({ message: 'Server error' });
  }
};

const closeCycle = async (req, res) => {
  if (!assertValid(req, res)) return;
  try {
    const { tenantId, _id: userId } = req.user;
    const { id } = req.params;

    const cycle = await ReviewCycle.findOneAndUpdate(
      { _id: id, tenantId, status: 'Calibration' },
      { $set: { status: 'Closed' } },
      { new: true }
    );
    if (!cycle) return res.status(400).json({ message: 'Cycle not in Calibration' });

    await Review.updateMany({ tenantId, cycleId: id }, { $set: { status: 'Closed' } });

    await new AuditLog({
      tenantId,
      userId,
      action: 'closed review cycle',
      details: { cycleId: id },
    }).save();

    res.json(cycle);
  } catch (e) {
    console.error('closeCycle', e);
    res.status(500).json({ message: 'Server error' });
  }
};

/* ---------------- reviews ---------------- */
const generateReviews = async (req, res) => {
  if (!assertValid(req, res)) return;
  try {
    const { tenantId } = req.user;
    const { id } = req.params;
    const { employeeIds } = req.body;

    const cycle = await ReviewCycle.findOne({ _id: id, tenantId }).lean();
    if (!cycle) return res.status(404).json({ message: 'Cycle not found' });

    if (!['Draft','Open'].includes(cycle.status)) return res.status(409).json({ message: 'Review cycle is locked' });
    const ids = [...new Set(employeeIds)];
    if (ids.some(id => !mongoose.isObjectIdOrHexString(id)) ||
        await Employee.countDocuments({ tenantId, _id: { $in: ids } }) !== ids.length) {
      return res.status(400).json({ message: 'Select employees in this workspace' });
    }
    const result = await Review.bulkWrite(ids.map(employeeId => ({ updateOne: {
      filter: { tenantId, cycleId: id, employeeId }, update: { $setOnInsert: { status: 'Pending' } }, upsert: true,
    } })));
    res.json({ created: result.upsertedCount });
  } catch (e) {
    console.error('generateReviews', e);
    res.status(500).json({ message: 'Server error' });
  }
};

const myReviews = async (req, res) => {
  try {
    const { tenantId, employeeId } = req.user;
    if (!employeeId) return res.json([]);
    const rows = await Review.find({ tenantId, employeeId }).populate('cycleId').sort({ createdAt: -1 });
    res.json(rows);
  } catch (e) {
    console.error('myReviews', e);
    res.status(500).json({ message: 'Server error' });
  }
};

const teamReviews = async (req, res) => {
  try {
    const { tenantId } = req.user;
    const rows = await Review.find({ tenantId, ...await managerScope(req.user) })
      .populate('employeeId', 'name department designation')
      .populate('cycleId')
      .sort({ createdAt: -1 });
    res.json(rows);
  } catch (e) {
    console.error('teamReviews', e);
    res.status(500).json({ message: 'Server error' });
  }
};

const addPeers = async (req, res) => {
  if (!assertValid(req, res)) return;
  try {
    const { tenantId } = req.user;
    const { id } = req.params;
    const { peerIds } = req.body;

    const rev = await Review.findOne({ _id: id, tenantId });
    if (!rev) return res.status(404).json({ message: 'Review not found' });

    const requested = [...new Set((peerIds || []).map(String))];
    if (requested.length && await Employee.countDocuments({tenantId,_id:{$in:requested}})!==requested.length) {
      return res.status(400).json({message:'Choose peer reviewers from this company'});
    }
    const unique = new Set((rev.peers || []).map((p) => String(p.peerId)));
    (peerIds || []).forEach((pid) => {
      if (mongoose.Types.ObjectId.isValid(pid)) unique.add(String(pid));
    });

    rev.peers = Array.from(unique).map((pid) => ({ peerId: pid }));
    await rev.save();

    res.json(rev);
  } catch (e) {
    console.error('addPeers', e);
    res.status(500).json({ message: 'Server error' });
  }
};

const coerceRatings = (x) => {
  if (!Array.isArray(x)) return [];
  // keep only items like {key: string, score: number 1..5}
  return x
    .map(r => ({ key: String(r?.key || '').trim(), score: Number(r?.score) }))
    .filter(r => r.key && Number.isFinite(r.score) && r.score >= 1 && r.score <= 5);
};

const submitSelf = async (req, res) => {
  if (!assertValid(req, res)) return;
  const { tenantId, employeeId } = req.user;
  const { id } = req.params;

  const rev = await Review.findOne({ _id: id, tenantId, employeeId });
  if (!rev) return res.status(404).json({ message: 'Review not found' });

  const ratings  = coerceRatings(req.body.ratings);
  const comments = typeof req.body.comments === 'string' ? req.body.comments : '';

  if (!['Pending','Self_Submitted'].includes(rev.status) || !await ReviewCycle.exists({ _id: rev.cycleId, tenantId, status: 'Open' })) return res.status(409).json({ message: 'Self review is locked' });
  rev.self = { ratings, comments, submittedAt: new Date() };
  if (rev.status === 'Pending') rev.status = 'Self_Submitted';
  await rev.save();

  res.json(rev);
};

const submitManager = async (req, res) => {
  if (!assertValid(req, res)) return;
  const { tenantId } = req.user;
  const { id } = req.params;

  const rev = await Review.findOne({ _id: id, tenantId, ...await managerScope(req.user) });
  if (!rev) return res.status(404).json({ message: 'Review not found' });

  const ratings  = coerceRatings(req.body.ratings);
  const comments = typeof req.body.comments === 'string' ? req.body.comments : '';

  if (String(rev.employeeId) === String(req.user.employeeId)) return res.status(403).json({ message: 'Another reviewer must assess your review' });
  if (!['Self_Submitted','Manager_Submitted'].includes(rev.status) || !await ReviewCycle.exists({ _id: rev.cycleId, tenantId, status: 'Open' })) return res.status(409).json({ message: 'Manager review follows an open self submission' });
  rev.manager = { ratings, comments, submittedAt: new Date() };
  if (rev.status === 'Self_Submitted') rev.status = 'Manager_Submitted';
  await rev.save();

  res.json(rev);
};

const submitPeer = async (req, res) => {
  if (!assertValid(req, res)) return;
  const { tenantId, employeeId: peerId } = req.user;
  if (!peerId) return res.status(403).json({ message: 'Employee profile is not linked' });
  const { id } = req.params;

  const rev = await Review.findOne({ _id: id, tenantId });
  if (!rev) return res.status(404).json({ message: 'Review not found' });

  const p = (rev.peers || []).find(x => String(x.peerId) === String(peerId));
  if (!p) return res.status(400).json({ message: 'Peer not assigned' });

  if (['Calibrated','Closed'].includes(rev.status) || !await ReviewCycle.exists({ _id: rev.cycleId, tenantId, status: 'Open' })) return res.status(409).json({ message: 'Peer review is locked' });
  p.ratings   = coerceRatings(req.body.ratings);
  p.comments  = typeof req.body.comments === 'string' ? req.body.comments : '';
  p.submittedAt = new Date();
  await rev.save();

  res.json(rev);
};


const finalize = async (req, res) => {
  if (!assertValid(req, res)) return;
  try {
    const { tenantId } = req.user;
    const { id } = req.params;
    const { finalRating, notes } = req.body;

    const rev = await Review.findOne({ _id: id, tenantId }).populate('cycleId');
    if (!rev) return res.status(404).json({ message: 'Review not found' });

    if (rev.cycleId.status !== 'Calibration' || !['Manager_Submitted','Calibrated'].includes(rev.status)) return res.status(409).json({ message: 'Final ratings require a manager review in calibration' });
    const tmpl = await ReviewTemplate.findOne({_id:rev.cycleId.templateId,tenantId}).lean();
    const Q = flatQuestions(tmpl || { sections: [] });

    const selfScore = weightedAverage(rev.self?.ratings || [], Q);
    const mgrScore = weightedAverage(rev.manager?.ratings || [], Q);

    rev.finalRating = Number(finalRating);
    rev.calibrationNotes = notes || '';
    rev.status = 'Calibrated';
    await rev.save();

    res.json({ review: rev, selfScore, mgrScore });
  } catch (e) {
    console.error('finalize', e);
    res.status(500).json({ message: 'Server error' });
  }
};

/* ---------------- analytics ---------------- */
const distribution = async (req, res) => {
  try {
    const { tenantId } = req.user;
    const { cycleId } = req.query || {};
    if (!ok(cycleId) || !mongoose.Types.ObjectId.isValid(cycleId)) {
      return res.status(400).json({ message: 'Valid cycleId required' });
    }

    const rows = await Review.aggregate([
      { $match: { tenantId, cycleId: new mongoose.Types.ObjectId(cycleId) } },
      { $group: { _id: '$finalRating', count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]);
    res.json(rows);
  } catch (e) {
    console.error('distribution', e);
    res.status(500).json({ message: 'Server error' });
  }
};

const adminListReviews = async (req, res) => {
  const { tenantId } = req.user;
  const { cycleId, employeeId, status } = req.query || {};
  const q = { tenantId };
  if (cycleId) q.cycleId = cycleId;
  if (employeeId) q.employeeId = employeeId;
  if (status) q.status = status;

  const rows = await Review.find(q)
    .populate('employeeId', 'name department designation')
    .populate({
      path: 'cycleId',
      populate: { path: 'templateId' } // include template (sections/questions)
    })
    .sort({ createdAt: -1 })
    .lean();

  res.json(rows);
};

const managerListReviews = async (req, res) => {
  // NOTE: scope to manager’s team later by managerId/team logic.
  const { tenantId } = req.user;
  const { cycleId, employeeId, status } = req.query || {};
  const q = { tenantId };
  if (cycleId) q.cycleId = cycleId;
  if (employeeId) q.employeeId = employeeId;
  if (status) q.status = status;

  const rows = await Review.find({ $and: [q, await managerScope(req.user)] })
    .populate('employeeId', 'name department designation')
    .populate({
      path: 'cycleId',
      populate: { path: 'templateId' }
    })
    .sort({ createdAt: -1 })
    .lean();

  res.json(rows);
};

const getReviewDetail = async (req, res) => {
  const { tenantId } = req.user;
  const { id } = req.params;

  const rev = await Review.findOne({ _id: id, tenantId, ...await managerScope(req.user) })
    .populate('employeeId', 'name email department designation')
    .populate({
      path: 'cycleId',
      populate: { path: 'templateId' }
    })
    .lean();

  if (!rev) return res.status(404).json({ message: 'Review not found' });

  // Structure a clean payload
  res.json({
    _id: rev._id,
    status: rev.status,
    employee: rev.employeeId,
    cycle: {
      _id: rev.cycleId?._id,
      name: rev.cycleId?.name,
      periodStart: rev.cycleId?.periodStart,
      periodEnd: rev.cycleId?.periodEnd,
    },
    template: rev.cycleId?.templateId || null, // has sections/questions
    self: rev.self || null,        // { ratings:[{key,score,comment}], comments, submittedAt }
    manager: rev.manager || null,  // same shape
    peers: rev.peers || [],        // [{peerId, ratings, comments, submittedAt}]
    final: {
      rating: rev.finalRating ?? null,
      notes: rev.calibrationNotes || ''
    }
  });
};

/* ---------------- exports ---------------- */
module.exports = {
  // validators
  vGoalCreate,
  vGoalId,
  vCycleCreate,
  vCycleId,
  vGenerateReviews,
  vReviewId,
  vPeerAdd,
  vSelfSubmit,
  vManagerSubmit,
  vPeerSubmit,
  vFinalize,

  // goals
  createGoal,
  updateGoal,
  listMyGoals,
  listGoals,

  // cycles
  createCycle,
  listCycles,
  openCycle,
  moveToCalibration,
  closeCycle,

  // reviews
  generateReviews,
  myReviews,
  teamReviews,
  addPeers,
  submitSelf,
  submitManager,
  submitPeer,
  finalize,

  // analytics
  distribution,
  adminListReviews,
  managerListReviews,
  getReviewDetail
};
