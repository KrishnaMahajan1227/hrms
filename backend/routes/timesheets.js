const router = require('express').Router();
const { authMiddleware, roleMiddleware } = require('../middlewares/auth');
const {
  validateUpsert,
  validateList,
  validateStatus,
  upsertTimesheet,
  listTimesheets,
  updateStatus,
  listAnalytics,
} = require('../controllers/timesheetController');

// Create/Update (Employee self; HR/Admin may upsert for someone)
router.post('/upsert',
  authMiddleware,
  roleMiddleware(['Employee','HR','Manager','Admin']),
  validateUpsert,
  upsertTimesheet
);

// List (Employee sees own; HR/Manager/Admin can filter)
router.get('/',
  authMiddleware,
  roleMiddleware(['Employee','HR','Manager','Admin']),
  validateList,
  listTimesheets
);

// Approve/Reject
router.put('/:id/status',
  authMiddleware,
  roleMiddleware(['HR','Manager','Admin']),
  validateStatus,
  updateStatus
);

// Analytics (approved only)
router.get('/analytics',
  authMiddleware,
  roleMiddleware(['HR','Manager','Admin']),
  listAnalytics
);

module.exports = router;
