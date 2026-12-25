const router = require('express').Router();
const { authMiddleware, roleMiddleware } = require('../middlewares/auth');

// be compatible with both default and named export
const rawModuleMw = require('../middlewares/moduleMiddleware');
const moduleMiddleware = typeof rawModuleMw === 'function' ? rawModuleMw : rawModuleMw.moduleMiddleware;

const {
  validateCreate, validateUpdate, validateMoveStage, validateResume,
  list, getOne, create, update, moveStage, updateResume,
  validateAssign, validateInterviewCreate, validateInterviewUpdate,
  assign, addInterview, updateInterview, removeInterview,
  listInterviewers, downloadResume
} = require('../controllers/candidateController');

// -------- specific routes FIRST --------
router.get('/interviewers',
  authMiddleware,
  roleMiddleware(['HR','Manager','Admin'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  listInterviewers
);

router.get('/:id/resume',
  authMiddleware,
  roleMiddleware(['HR','Admin','Manager'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  downloadResume
);

router.put('/:id/stage',
  authMiddleware,
  roleMiddleware(['HR','Manager','Admin'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  validateMoveStage,
  moveStage
);

router.put('/:id/assign',
  authMiddleware,
  roleMiddleware(['HR','Manager','Admin'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  validateAssign,
  assign
);

router.post('/:id/interviews',
  authMiddleware,
  roleMiddleware(['HR','Manager','Admin'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  validateInterviewCreate,
  addInterview
);

router.put('/:id/interviews/:idx',
  authMiddleware,
  roleMiddleware(['HR','Manager','Admin'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  validateInterviewUpdate,
  updateInterview
);

router.delete('/:id/interviews/:idx',
  authMiddleware,
  roleMiddleware(['HR','Manager','Admin'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  removeInterview
);

// -------- collection + param routes --------
router.get('/',
  authMiddleware,
  roleMiddleware(['HR','Admin','Manager'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  list
);

router.post('/',
  authMiddleware,
  roleMiddleware(['HR','Admin'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  validateCreate,
  create
);

router.get('/:id',
  authMiddleware,
  roleMiddleware(['HR','Admin','Manager'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  getOne
);

router.put('/:id',
  authMiddleware,
  roleMiddleware(['HR','Admin'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  validateUpdate,
  update
);

router.put('/:id/resume',
  authMiddleware,
  roleMiddleware(['HR','Admin'], ['Recruiter']),
  moduleMiddleware(['Recruitment']),
  validateResume,
  updateResume
);

module.exports = router;
