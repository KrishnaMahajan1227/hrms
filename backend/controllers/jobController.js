const { body, query, validationResult } = require('express-validator');
const Job = require('../models/Job');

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
  const rows = await Job.find(q).sort({ createdAt: -1 });
  res.json(rows);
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
  const payload = { ...req.body, tenantId, createdBy: userId };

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
    doc = await Job.create(payload);
  }
  res.json(doc);
};

const remove = async (req, res) => {
  const { tenantId } = req.user;
  const { id } = req.params;
  const ok = await Job.findOneAndDelete({ _id: id, tenantId });
  if (!ok) return res.status(404).json({ message: 'Job not found' });
  res.json({ ok: true });
};

module.exports = { validateUpsert, list, getOne, upsert, remove };
