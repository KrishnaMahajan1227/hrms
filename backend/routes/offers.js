const router = require('express').Router();
const { authMiddleware, roleMiddleware } = require('../middlewares/auth');

// be compatible with both default and named export
const rawModuleMw = require('../middlewares/moduleMiddleware');
const moduleMiddleware = typeof rawModuleMw === 'function' ? rawModuleMw : rawModuleMw.moduleMiddleware;

const {
  validateOfferCreate,
  validateOfferStatus,
  listByCandidate,
  create,
  setStatus,
} = require('../controllers/offerController');

// List offers (filter by ?candidateId=)
router.get('/',
  authMiddleware,
  roleMiddleware(['HR','Admin','Manager'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  listByCandidate
);

// Create offer
router.post('/',
  authMiddleware,
  roleMiddleware(['HR','Admin'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  validateOfferCreate,
  create
);

// Update offer status
router.put('/:id/status',
  authMiddleware,
  roleMiddleware(['HR','Admin'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  validateOfferStatus,
  setStatus
);

module.exports = router;
