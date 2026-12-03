// backend/routes/holidays.js
const express = require('express');
const router = express.Router();
const { authMiddleware, roleMiddleware } = require('../middlewares/auth');

// Some repos export moduleMiddleware as default, some as named — handle both:
const maybeModuleMw = require('../middlewares/moduleMiddleware');
const moduleMiddleware =
  typeof maybeModuleMw === 'function' ? maybeModuleMw : maybeModuleMw.moduleMiddleware;

const {
  validateCreate,
  validateUpdate,
  validateList,
  list,
  create,
  update,
  remove,
} = require('../controllers/holidayController');

// HR/Admin can CRUD; Everyone with module can view
router.get(
  '/',
  authMiddleware,
  roleMiddleware(['Admin', 'HR', 'Employee', 'Manager']),
  moduleMiddleware(['LeaveManagement']),
  validateList,
  list
);

router.post(
  '/',
  authMiddleware,
  roleMiddleware(['Admin', 'HR']),
  moduleMiddleware(['LeaveManagement']),
  validateCreate,
  create
);

router.put(
  '/:id',
  authMiddleware,
  roleMiddleware(['Admin', 'HR']),
  moduleMiddleware(['LeaveManagement']),
  validateUpdate,
  update
);

router.delete(
  '/:id',
  authMiddleware,
  roleMiddleware(['Admin', 'HR']),
  moduleMiddleware(['LeaveManagement']),
  remove
);

module.exports = router;
