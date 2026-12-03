const { body, validationResult } = require('express-validator');
const Offer = require('../models/Offer');
const Candidate = require('../models/Candidate');

const validateOfferCreate = [
  body('candidateId').isMongoId(),
  body('title').isString().notEmpty(),
  body('salary').optional().isString(),
  body('startDate').optional().isISO8601(),
  body('notes').optional().isString(),
  body('attachments').optional().isArray(),
];

const validateOfferStatus = [
  body('status').isIn(['Draft','Sent','Accepted','Declined']),
];

const listByCandidate = async (req, res) => {
  const { tenantId } = req.user;
  const { candidateId } = req.query;
  const q = { tenantId };
  if (candidateId) q.candidateId = candidateId;
  const rows = await Offer.find(q).sort({ createdAt: -1 });
  res.json(rows);
};

const create = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { tenantId, _id: userId } = req.user;
  const { candidateId } = req.body;

  const cand = await Candidate.findOne({ _id: candidateId, tenantId });
  if (!cand) return res.status(404).json({ message: 'Candidate not found' });

  const payload = { ...req.body, tenantId, createdBy: userId };
  if (payload.startDate) payload.startDate = new Date(payload.startDate);

  const doc = await Offer.create(payload);
  res.status(201).json(doc);
};

const setStatus = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { tenantId } = req.user;
  const { id } = req.params;
  const { status } = req.body;

  const doc = await Offer.findOne({ _id: id, tenantId });
  if (!doc) return res.status(404).json({ message: 'Offer not found' });

  doc.status = status;
  await doc.save();

  res.json(doc);
};

module.exports = {
  validateOfferCreate,
  validateOfferStatus,
  listByCandidate,
  create,
  setStatus,
};
