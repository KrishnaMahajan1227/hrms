// routes/onboarding.js
const router = require('express').Router();
const { authMiddleware, roleMiddleware } = require('../middlewares/auth');

// be compatible with both default and named export
const rawModuleMw = require('../middlewares/moduleMiddleware');
const moduleMiddleware = typeof rawModuleMw === 'function' ? rawModuleMw : rawModuleMw.moduleMiddleware;

const {
  validateTaskUpsert,
  validateList,
  list,
  upsert,
  setStatus,
  remove,
  validateHire,   // ⬅️ NEW
  hire,           // ⬅️ NEW
} = require('../controllers/onboardingController');

// List tasks (HR/Admin/Manager view; Employee sees only assigned tasks)
router.get('/',
  authMiddleware,
  roleMiddleware(['HR','Admin','Manager','Employee']),
  moduleMiddleware(['Onboarding']),
  validateList,
  list
);

// NEW: Hire (create User + Employee + seed tasks, return temp password if new user)
router.post('/hire',
  authMiddleware,
  roleMiddleware(['HR','Admin'], ['Recruiter']),
  moduleMiddleware(['Onboarding']),
  validateHire,
  hire
);

// Create/Update tasks (HR/Admin)
router.post('/',
  authMiddleware,
  roleMiddleware(['HR','Admin']),
  moduleMiddleware(['Onboarding']),
  validateTaskUpsert,
  upsert
);

router.put('/:id',
  authMiddleware,
  roleMiddleware(['HR','Admin']),
  moduleMiddleware(['Onboarding']),
  validateTaskUpsert,
  upsert
);

// Update status
router.put('/:id/status',
  authMiddleware,
  roleMiddleware(['HR','Admin','Manager','Employee']),
  moduleMiddleware(['Onboarding']),
  (req, res, next) => {
    if (!['Pending','Done'].includes(req.body.status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }
    next();
  },
  setStatus
);

// Delete (HR/Admin)
router.delete('/:id',
  authMiddleware,
  roleMiddleware(['HR','Admin']),
  moduleMiddleware(['Onboarding']),
  remove
);

module.exports = router;
