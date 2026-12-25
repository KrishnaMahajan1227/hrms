const { body, query, validationResult } = require('express-validator');
const Job = require('../models/Job');
const Candidate = require('../models/Candidate');

const editable = ['title','code','departmentId','designationId','locationId','description','requirements','team','workLocation','experience','employmentType','status'];

const validateUpsert = [
  body('title').isString().notEmpty(),
  body('status').optional().isIn(['Draft','Open','Closed']),
  body('employmentType').optional().isIn(['Full-Time','Part-Time','Contract','Intern','Temporary']),
  body('departmentId').optional({ nullable: true, checkFalsy: true }).isMongoId().withMessage('Invalid departmentId'),
  body('designationId').optional({ nullable: true, checkFalsy: true }).isMongoId().withMessage('Invalid designationId'),
  body('locationId').optional({ nullable: true, checkFalsy: true }).isMongoId().withMessage('Invalid locationId'),
];

const list = async (req, res) => {
  const { tenantId } = req.user;
  const { status } = req.query;
  const q = { tenantId };
  if (status) q.status = status;
  const [rows, counts] = await Promise.all([
    Job.find(q).sort({ createdAt: -1 }).lean(),
    Candidate.aggregate([{ $match: { tenantId, jobId: { $ne: null } } }, { $group: { _id: '$jobId',
      total: { $sum: 1 }, fresh: { $sum: { $cond: [{ $eq: ['$stage', 'Applied'] }, 1, 0] } } } }]),
  ]);
  const byJob = new Map(counts.map(row => [String(row._id), row]));
  res.json(rows.map(job => ({ ...job, applicants: byJob.get(String(job._id))?.total || 0,
    newApplicants: byJob.get(String(job._id))?.fresh || 0 })));
};

const getOne = async (req, res) => {
  const { tenantId } = req.user;
  const { id } = req.params;
  const doc = await Job.findOne({ _id: id, tenantId });
  if (!doc) return res.status(404).json({ message: 'Job not found' });
  res.json(doc);
};

const upsert = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { tenantId, _id: userId } = req.user;
  const payload = Object.fromEntries(editable.filter(key => key in req.body).map(key => [key, req.body[key]]));

  ['departmentId','designationId','locationId'].forEach(k => {
  if (payload[k] === '' || payload[k] === null) delete payload[k];
});

  // If client sends id -> update; else create
  const id = req.body._id || req.params.id || null;
  let doc;
  if (id) {
    doc = await Job.findOneAndUpdate({ _id: id, tenantId }, { $set: payload }, { new: true });
    if (!doc) return res.status(404).json({ message: 'Job not found' });
  } else {
    doc = await Job.create({ ...payload, tenantId, createdBy: userId });
  }
  res.json(doc);
};

const setStatus = async (req, res) => {
  if (!['Draft','Open','Closed'].includes(req.body.status)) return res.status(400).json({ message: 'Invalid status' });
  const doc = await Job.findOneAndUpdate({ _id: req.params.id, tenantId: req.user.tenantId },
    { $set: { status: req.body.status } }, { new: true });
  if (!doc) return res.status(404).json({ message: 'Job not found' });
  res.json(doc);
};

const remove = async (req, res) => {
  const { tenantId } = req.user;
  const { id } = req.params;
  if (await Candidate.exists({ tenantId, jobId: id })) {
    return res.status(409).json({ message: 'This job has applicants. Close it instead of deleting.' });
  }
  const ok = await Job.findOneAndDelete({ _id: id, tenantId });
  if (!ok) return res.status(404).json({ message: 'Job not found' });
  res.json({ ok: true });
};

module.exports = { validateUpsert, list, getOne, upsert, setStatus, remove };
