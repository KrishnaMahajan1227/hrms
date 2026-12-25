const router = require('express').Router();
const { authMiddleware, roleMiddleware } = require('../middlewares/auth');
const { moduleMiddleware } = require('../middlewares/moduleMiddleware');
const { validateUpsert, list, getOne, upsert, setStatus, remove } = require('../controllers/jobController');

// HR/Admin manage jobs; Manager can view
router.get('/',
  authMiddleware,
  roleMiddleware(['HR','Admin','Manager'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  list
);

router.get('/:id',
  authMiddleware,
  roleMiddleware(['HR','Admin','Manager'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  getOne
);

router.post('/',
  authMiddleware,
  roleMiddleware(['HR','Admin'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  validateUpsert,
  upsert
);

router.put('/:id',
  authMiddleware,
  roleMiddleware(['HR','Admin'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  validateUpsert,
  upsert
);

router.put('/:id/status',
  authMiddleware,
  roleMiddleware(['HR','Admin'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  setStatus
);

router.delete('/:id',
  authMiddleware,
  roleMiddleware(['HR','Admin'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  remove
);

module.exports = router;
