// backend/routes/leaves.js
const express = require('express');
const router = express.Router();
const { authMiddleware, roleMiddleware } = require('../middlewares/auth');

const {
  validateLeave,
  validateLeaveStatus,
  createLeave,
  getLeaves,
  updateLeave,
  getLeaveAnalytics,
  getLeaveBalance,
  getNotifications,
  markNotificationRead,
} = require('../controllers/leaveController');

const leaveCtrl = require('../controllers/leaveController');


router.get('/policy', authMiddleware, roleMiddleware(['Admin']), leaveCtrl.getPolicy);
router.put('/policy', authMiddleware, roleMiddleware(['Admin']), leaveCtrl.savePolicy);
router.post('/maternity', authMiddleware, roleMiddleware(['Admin','HR','Manager']), leaveCtrl.recordMaternity);

// Employee can create; Admin/HR can also create on behalf of someone (if you want)
router.post('/', authMiddleware, roleMiddleware(['Admin', 'HR', 'Employee', 'Manager']), validateLeave, createLeave);

// Everyone with module can list (in controller, Employee only sees self)
router.get('/', authMiddleware, roleMiddleware(['Admin', 'HR', 'Employee', 'Manager']), getLeaves);

router.get('/workspace', authMiddleware, roleMiddleware(['Admin','HR','Manager','Employee']), leaveCtrl.leaveWorkspace);

// Status updates: HR/Admin for HR_Approved; Manager/Admin for Manager_Approved; any approver can Reject
router.put('/:id', authMiddleware, roleMiddleware(['Admin', 'HR', 'Manager']), validateLeaveStatus, updateLeave);

// Analytics usually for Admin/HR
router.get('/analytics', authMiddleware, roleMiddleware(['Admin', 'HR']), getLeaveAnalytics);

// Balance visible to Admin/HR and Employee (own)
router.post('/:id/withdraw', authMiddleware, async (req, res) => {
  const { tenantId, employeeId } = req.user;
  if (!employeeId) return res.status(403).json({ message:'A linked profile is required' });
  const row = await require('../models/Leave').findOneAndUpdate({ tenantId, employeeId, _id:req.params.id, status:'Pending' },
    { $set:{ status:'Withdrawn' } }, { new:true });
  if (!row) return res.status(409).json({ message:'Only your pending leave can be withdrawn' });
  res.json(row);
});
router.put('/balance/:id', authMiddleware, roleMiddleware(['Admin','HR']), leaveCtrl.adjustBalance);
router.get('/balance', authMiddleware, roleMiddleware(['Admin', 'HR', 'Employee', 'Manager']), getLeaveBalance);

// Notifications
router.get('/notifications', authMiddleware, roleMiddleware(['Admin', 'HR', 'Employee', 'Manager']), getNotifications);
router.put('/notifications/:id/read', authMiddleware, roleMiddleware(['Admin', 'HR', 'Employee', 'Manager']), markNotificationRead);
router.get('/me', authMiddleware, roleMiddleware(['Employee','Admin','HR','Manager']), leaveCtrl.listMyApproved);



module.exports = router;
