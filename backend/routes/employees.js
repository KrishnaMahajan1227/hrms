const express = require('express');
const router = express.Router();
const { authMiddleware, roleMiddleware } = require('../middlewares/auth');
const {
  reportingManagers,
  syncReportingRoles,
  completeOwnProfile,
  validateEmployee,
  createEmployee,
  getEmployees,
  getEmployeeById,
  updateEmployee,
  deleteEmployee,
  getEmployeeAnalytics,
  getEmployeeMe,
} = require('../controllers/employeeController');

const staffSelf = [authMiddleware,roleMiddleware(['Manager','Admin','HR']),require('../middlewares/moduleMiddleware').moduleMiddleware(['Attendance'])];
router.get('/me/setup-options', ...staffSelf, require('../utils/employeePlacement').placementOptions);
router.post('/me/profile', ...staffSelf, completeOwnProfile);
router.get('/placement-options',authMiddleware,roleMiddleware(['Admin','HR']),require('../utils/employeePlacement').placementOptions);
router.post('/sync-reporting-roles',authMiddleware,roleMiddleware(['Admin']),syncReportingRoles);
router.get('/reporting-managers', authMiddleware, roleMiddleware(['Admin','HR']), reportingManagers);
// Specific routes first
router.get('/analytics', authMiddleware, roleMiddleware(['Admin', 'HR']), getEmployeeAnalytics);
router.get('/me', authMiddleware, roleMiddleware(['Admin', 'HR', 'Employee', 'Manager']), getEmployeeMe);

router.get('/', authMiddleware, async (req, res, next) => {
  if (req.user.duty === 'Payroll specialist') {
    return res.json(await require('../models/Employee').find({ tenantId: req.user.tenantId }).select('name department designation'));
  }
  if (req.user.role !== 'Manager') return next();
  res.json(await require('../models/Employee').find({ tenantId: req.user.tenantId, managerUserId: req.user._id }).select('name department designation location'));
});
// Generic routes after
router.post('/', authMiddleware, roleMiddleware(['Admin', 'HR']), validateEmployee, createEmployee);
router.get('/', authMiddleware, roleMiddleware(['Admin', 'HR']), getEmployees);
router.get('/:id', authMiddleware, roleMiddleware(['Admin', 'HR']), getEmployeeById);
router.put('/:id', authMiddleware, roleMiddleware(['Admin', 'HR']), validateEmployee, updateEmployee);
router.delete('/:id', authMiddleware, roleMiddleware(['Admin', 'HR']), deleteEmployee);

module.exports = router;