const express = require('express');
const router = express.Router();
const { authMiddleware, roleMiddleware } = require('../middlewares/auth');
const {
  validateEmployee,
  createEmployee,
  getEmployees,
  getEmployeeById,
  updateEmployee,
  deleteEmployee,
  getEmployeeAnalytics,
  getEmployeeMe,
} = require('../controllers/employeeController');

router.get('/placement-options',authMiddleware,roleMiddleware(['Admin','HR']),require('../utils/employeePlacement').placementOptions);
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