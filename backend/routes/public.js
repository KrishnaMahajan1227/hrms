const router = require('express').Router();
const { body, query, validationResult } = require('express-validator');
const Job = require('../models/Job');
const Candidate = require('../models/Candidate');

router.get('/config', (_req, res) => res.json({ tenantId: process.env.PUBLIC_TENANT_ID || '' }));

router.use(async(req,res,next)=>{
  const tenantId=req.method==='GET'?req.query.tenantId:req.body.tenantId;
  if(typeof tenantId!=='string' || await require('../models/Company').exists({tenantId,status:{$ne:'Active'}}) ||
      !await require('../models/User').exists({tenantId,role:'Admin',disabled:{$ne:true}})) return res.status(404).json({message:'Workspace unavailable'});
  next();
});

// helper
const send400 = (res, errors) => res.status(400).json({ errors });

// ------------- PUBLIC: List Open Jobs ---------------
// GET /api/public/jobs?tenantId=TENANT
router.get('/jobs',
  query('tenantId').isString().notEmpty(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return send400(res, errors.array());

    const { tenantId } = req.query;
    const rows = await Job.find({ tenantId, status: 'Open' })
      .select('title code employmentType description requirements createdAt')
      .sort({ createdAt: -1 });
    res.json(rows);
  }
);

// ------------- PUBLIC: Candidate Apply ---------------
// POST /api/public/candidates/apply
router.post('/candidates/apply',
  body('tenantId').isString().notEmpty(),
  body('name').isString().notEmpty(),
  body('email').optional({ values: 'falsy' }).isEmail(),
  body('phone').optional().isString(),
  body('jobId').optional({ nullable: true, checkFalsy: true }).isMongoId().withMessage('Invalid jobId'),
  body('resumeUrl').optional().isString(),
  body('resumePublicId').optional().isString(),
  body('notes').optional().isString(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return send400(res, errors.array());

    const { tenantId, name, email, phone, jobId, resumeUrl, resumePublicId, notes } = req.body;

    // if jobId provided, ensure job belongs to tenant and is Open
    if (jobId) {
      const j = await Job.findOne({ _id: jobId, tenantId, status: 'Open' });
      if (!j) return res.status(404).json({ message: 'Job not found or not open' });
    }

    const payload = {
      tenantId,
      name,
      email: email || '',
      phone: phone || '',
      jobId: jobId || null,
      resumeUrl: resumeUrl || '',
      resumePublicId: resumePublicId || '',
      notes: notes || '',
      stage: 'Applied',
      source: 'Careers',
      assignedTo: null,
      interviews: [],
    };

    const created = await Candidate.create(payload);
    res.status(201).json({ ok: true, candidateId: created._id });
  }
);

module.exports = router;
