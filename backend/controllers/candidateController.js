const { body, validationResult } = require('express-validator');
const { Types } = require('mongoose');
const Candidate = require('../models/Candidate');
const User = require('../models/User');
const Resume = require('../models/Resume');
const { webLink } = require('../utils/resume');

// keep tagsText in sync
const prepare = (payload = {}) => {
  const fields = ['name','email','phone','source','jobId','notes','resumeUrl','resumePublicId','tags','rating'];
  const p = Object.fromEntries(fields.filter(key => key in payload).map(key => [key, payload[key]]));
  if ('tags' in p) {
    if (!Array.isArray(p.tags)) delete p.tags;
    else p.tags = p.tags.map(String);
  }
  if (p.resumeUrl && !webLink(p.resumeUrl)) delete p.resumeUrl;
  if (Array.isArray(p.tags)) p.tagsText = p.tags.join(' ');
  return p;
};

// ----------------- Validators -----------------
const validateCreate = [
  body('name').isString().notEmpty(),
  body('email').optional().isString(),
  body('phone').optional().isString(),
  body('jobId').optional({ nullable: true, checkFalsy: true }).isMongoId(),
  body('stage').optional().isIn(['Applied','Screening','Interview','Offer','Rejected']),
  body('tags').optional().isArray(),
  body('notes').optional().isString(),
  body('resumeUrl').optional().isString(),
  body('resumePublicId').optional().isString(),
];

const validateUpdate = [
  body('name').optional().isString().notEmpty(),
  body('email').optional().isString(),
  body('phone').optional().isString(),
  body('jobId').optional({ nullable: true, checkFalsy: true }).isMongoId(),
  body('tags').optional().isArray(),
  body('notes').optional().isString(),
  body('resumeUrl').optional().isString(),
  body('resumePublicId').optional().isString(),
  body('rating').optional().isInt({ min: 0, max: 5 }),
];

const validateMoveStage = [
  body('stage').isIn(['Applied','Screening','Interview','Offer','Hired','Rejected']),
];

const validateResume = [
  body('resumeUrl').optional().isString(),
  body('resumePublicId').optional().isString(),
];

const validateAssign = [
  body('assignedTo').optional({ nullable: true, checkFalsy: true }).isMongoId(),
];

const validateInterviewCreate = [
  body('when').isISO8601(),
  body('type').optional().isString(),
  body('interviewerId').optional({ nullable: true, checkFalsy: true }).isMongoId(),
  body('feedback').optional().isString(),
];

const validateInterviewUpdate = [
  body('when').optional().isISO8601(),
  body('type').optional().isString(),
  body('interviewerId').optional({ nullable: true, checkFalsy: true }).isMongoId(),
  body('feedback').optional().isString(),
];

// ----------------- List & Get -----------------
const list = async (req, res) => {
  const { tenantId } = req.user;
  const { q, jobId, stage } = req.query;

  const filter = { tenantId };
  if (jobId) filter.jobId = jobId;
  if (stage) filter.stage = stage;

  let query = Candidate.find(filter)
    .populate({path:'jobId',select:'title',match:{tenantId}})
    .populate({path:'assignedTo',select:'name role',match:{tenantId}})
    .select('-resumePublicId')
    .sort({ updatedAt: -1 });

  if (q) {
    const match = String(q).slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    query = query.find({
      $or: [
        { name: { $regex: match, $options: 'i' } },
        { email: { $regex: match, $options: 'i' } },
        { phone: { $regex: match, $options: 'i' } },
        { tags:  { $elemMatch: { $regex: match, $options: 'i' } } },
      ],
    });
  }

  const rows = await query.exec();
  res.json(rows);
};

const getOne = async (req, res) => {
  const { tenantId } = req.user;
  const { id } = req.params;
  const doc = await Candidate.findOne({ _id: id, tenantId })
    .populate({path:'jobId',select:'title',match:{tenantId}})
    .populate({path:'assignedTo',select:'name email role',match:{tenantId}})
    .populate({path:'interviews.interviewerId',select:'name email role',match:{tenantId}});
  if (!doc) return res.status(404).json({ message: 'Candidate not found' });
  res.json(doc);
};

// ----------------- Create & Update -----------------
const create = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
  const { tenantId } = req.user;

  const payload = { ...prepare(req.body), tenantId, stage: req.body.stage || 'Applied' };
  if(payload.jobId && !await require('../models/Job').exists({_id:payload.jobId,tenantId})) return res.status(400).json({message:'Unknown job'});
  const doc = await Candidate.create(payload);
  res.status(201).json(doc);
};

const update = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
  const { tenantId } = req.user;
  const { id } = req.params;

  const payload = prepare(req.body);
  if(payload.jobId && !await require('../models/Job').exists({_id:payload.jobId,tenantId})) return res.status(400).json({message:'Unknown job'});
  const doc = await Candidate.findOneAndUpdate(
    { _id: id, tenantId },
    { $set: payload },
    { new: true }
  );
  if (!doc) return res.status(404).json({ message: 'Candidate not found' });
  res.json(doc);
};

// ----------------- Move Stage (with Hired hook) -----------------
const moveStage = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { stage } = req.body;
  if (stage === 'Hired') return res.status(409).json({ message: 'Use Mark hired to provision the employee login' });
  const doc = await Candidate.findOneAndUpdate({ _id: req.params.id, tenantId: req.user.tenantId,
    stage: { $ne: 'Hired' } }, { $set: { stage } }, { new: true });
  if (!doc) return res.status(409).json({ message: 'Candidate is unavailable or already hired' });
  res.json(doc);
};

// ----------------- Resume update -----------------
const updateResume = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { tenantId } = req.user;
  const { id } = req.params;
  if (!webLink(req.body.resumeUrl)) return res.status(400).json({ message: 'Resume link must start with http:// or https://' });
  const payload = {
    ...(req.body.resumeUrl ? { resumeUrl: req.body.resumeUrl } : {}),
    ...(req.body.resumePublicId ? { resumePublicId: req.body.resumePublicId } : {}),
  };

  const doc = await Candidate.findOneAndUpdate(
    { _id: id, tenantId },
    { $set: payload },
    { new: true }
  );
  if (!doc) return res.status(404).json({ message: 'Candidate not found' });
  res.json(doc);
};

// ----------------- Uploaded CV -----------------
const downloadResume = async (req, res) => {
  const { tenantId } = req.user;
  const file = await Resume.findOne({ tenantId, candidateId: req.params.id }).sort({ createdAt: -1 });
  if (!file) return res.status(404).json({ message: 'No resume file for this candidate' });
  res.attachment(file.filename).type(file.mime).send(file.data);
};

// ----------------- Assignment -----------------
const assign = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { tenantId, role } = req.user;
  if (!['HR','Admin','Manager'].includes(role)) return res.status(403).json({ message: 'Not allowed' });

  const { id } = req.params;
  const { assignedTo } = req.body;

  const doc = await Candidate.findOne({ _id: id, tenantId });
  if (!doc) return res.status(404).json({ message: 'Candidate not found' });

  if(assignedTo && !await User.exists({_id:assignedTo,tenantId})) return res.status(400).json({message:'Unknown assignee'});
  doc.assignedTo = assignedTo ? new Types.ObjectId(assignedTo) : null;
  await doc.save();

  res.json(doc);
};

// ----------------- Interviews -----------------
const addInterview = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { tenantId } = req.user;
  const { id } = req.params;
  const { when, type = '', interviewerId = null, feedback = '' } = req.body;

  const doc = await Candidate.findOne({ _id: id, tenantId });
  if (!doc) return res.status(404).json({ message: 'Candidate not found' });

  if(interviewerId && !await User.exists({_id:interviewerId,tenantId})) return res.status(400).json({message:'Unknown interviewer'});
  doc.interviews.push({
    when: new Date(when),
    type,
    interviewerId: interviewerId || null,
    feedback,
  });
  await doc.save();

  res.json(doc);
};

const updateInterview = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { tenantId } = req.user;
  const { id, idx } = req.params;
  const i = parseInt(idx, 10);

  const doc = await Candidate.findOne({ _id: id, tenantId });
  if (!doc) return res.status(404).json({ message: 'Candidate not found' });
  if (!Array.isArray(doc.interviews) || i < 0 || i >= doc.interviews.length) {
    return res.status(404).json({ message: 'Interview not found' });
  }

  const patch = req.body;
  if(patch.interviewerId && !await User.exists({_id:patch.interviewerId,tenantId})) return res.status(400).json({message:'Unknown interviewer'});
  if (patch.when) doc.interviews[i].when = new Date(patch.when);
  if (patch.type !== undefined) doc.interviews[i].type = patch.type;
  if (patch.feedback !== undefined) doc.interviews[i].feedback = patch.feedback;
  if (patch.interviewerId !== undefined) {
    doc.interviews[i].interviewerId = patch.interviewerId ? new Types.ObjectId(patch.interviewerId) : null;
  }

  await doc.save();
  res.json(doc);
};

const removeInterview = async (req, res) => {
  const { tenantId } = req.user;
  const { id, idx } = req.params;
  const i = parseInt(idx, 10);

  const doc = await Candidate.findOne({ _id: id, tenantId });
  if (!doc) return res.status(404).json({ message: 'Candidate not found' });
  if (!Array.isArray(doc.interviews) || i < 0 || i >= doc.interviews.length) {
    return res.status(404).json({ message: 'Interview not found' });
  }

  doc.interviews.splice(i, 1);
  await doc.save();
  res.json(doc);
};

// ----------------- Interviewers list -----------------
const listInterviewers = async (req, res) => {
  const { tenantId } = req.user;
  try {
    const u = await User.find({ tenantId, role: { $in: ['HR','Manager','Admin'] } })
      .select('_id name email role');
    res.json(u);
  } catch (e) {
    console.error('Error fetching interviewers:', e.name);
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = {
  validateCreate,
  validateUpdate,
  validateMoveStage,
  validateResume,
  list,
  getOne,
  create,
  update,
  moveStage,
  updateResume,
  downloadResume,
  validateAssign,
  validateInterviewCreate,
  validateInterviewUpdate,
  assign,
  addInterview,
  updateInterview,
  removeInterview,
  listInterviewers,
};
