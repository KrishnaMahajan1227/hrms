// Unauthenticated careers API. Company websites call it through careers-widget.js.
const router = require('express').Router();
const { body, query, validationResult } = require('express-validator');
const Job = require('../models/Job');
const Candidate = require('../models/Candidate');
const Resume = require('../models/Resume');
const Company = require('../models/Company');
const User = require('../models/User');
const Notification = require('../models/Notification');
const limit = require('../middlewares/authLimit');
const { readResume, webLink } = require('../utils/resume');

router.get('/config', (_req, res) => res.json({ tenantId: process.env.PUBLIC_TENANT_ID || '' }));

router.use(async(req,res,next)=>{
  const tenantId=req.method==='GET'?req.query.tenantId:req.body?.tenantId;
  if(typeof tenantId!=='string' || !tenantId || await Company.exists({tenantId,status:{$ne:'Active'}}) ||
      !await User.exists({tenantId,role:'Admin',disabled:{$ne:true}})) return res.status(404).json({message:'Workspace unavailable'});
  next();
});

const send400 = (res, errors) => res.status(400).json({ message: errors[0]?.msg || 'Invalid request', errors });

router.get('/company', async (req, res) => {
  const company = await Company.findOne({ tenantId: req.query.tenantId }).select('name').lean();
  res.json({ name: company?.name || req.query.tenantId });
});

// Only jobs marked Open are listed, so closing a job removes it from every website.
router.get('/jobs',
  query('tenantId').isString().notEmpty(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return send400(res, errors.array());
    const rows = await Job.find({ tenantId: req.query.tenantId, status: 'Open' })
      .select('title code employmentType team workLocation experience description requirements createdAt')
      .sort({ createdAt: -1 });
    res.json(rows);
  }
);

// Tell the hiring team. A failure here must not lose the application.
async function notifyRecruiters(tenantId, candidate, jobTitle) {
  try {
    const people = await User.find({ tenantId, disabled: { $ne: true }, modules: 'Recruitment',
      $or: [{ role: { $in: ['HR', 'Admin'] } }, { duty: 'Recruiter' }] }).select('_id').lean();
    if (people.length) await Notification.insertMany(people.map(person => ({ tenantId, userId: person._id,
      type: 'Application', relatedId: candidate._id, message: `${candidate.name} applied for ${jobTitle}` })));
  } catch (error) {
    console.error('Application notification failed:', error.name);
  }
}

const text = (field, max) => body(field).optional({ values: 'falsy' }).isString().isLength({ max })
  .withMessage(`${field} is too long`);

router.post('/candidates/apply',
  limit('careers-network', 40),
  limit('careers-applicant', 8, true),
  body('tenantId').isString().notEmpty(),
  body('name').isString().trim().notEmpty().withMessage('Enter your name').isLength({ max: 120 }),
  body('email').isString().trim().isEmail().withMessage('Enter a valid email address'),
  text('phone', 30),
  text('notes', 3000),
  body('jobId').optional({ values: 'falsy' }).isMongoId().withMessage('Invalid position'),
  body('resumeUrl').optional({ values: 'falsy' }).isString().isLength({ max: 500 }).custom(webLink)
    .withMessage('Resume link must start with http:// or https://'),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return send400(res, errors.array());
    const { tenantId, name, phone, jobId, resumeUrl, notes } = req.body;
    // Hidden field that people never see; automated spam tends to fill it.
    if (req.body.website) return res.status(201).json({ ok: true });
    const email = req.body.email.trim().toLowerCase();
    const file = readResume(req.body.resume);

    let job = null;
    if (jobId) {
      job = await Job.findOne({ _id: jobId, tenantId, status: 'Open' }).select('title');
      if (!job) return res.status(404).json({ message: 'This position is no longer open' });
    }
    // A repeat submission gets the same answer and creates nothing.
    if (await Candidate.exists({ tenantId, email, jobId: jobId || null, stage: { $nin: ['Rejected', 'Hired'] } })
      .collation({ locale: 'en', strength: 2 })) return res.status(201).json({ ok: true });

    const candidate = new Candidate({ tenantId, name: name.trim(), email, phone: phone || '', jobId: jobId || null,
      resumeUrl: resumeUrl || '', resumeName: file?.filename || '', coverNote: notes || '', stage: 'Applied', source: 'Careers' });
    if (file) await Resume.create({ tenantId, candidateId: candidate._id, ...file });
    await candidate.save();
    await notifyRecruiters(tenantId, candidate, job?.title || 'a general application');
    res.status(201).json({ ok: true });
  }
);

module.exports = router;
