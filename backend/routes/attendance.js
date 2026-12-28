const express = require('express');
const router = express.Router();
const { authMiddleware, roleMiddleware } = require('../middlewares/auth');
const { moduleMiddleware } = require('../middlewares/moduleMiddleware');

const ctrl = require('../controllers/attendanceController');

const verification = require('../controllers/punchVerification');
const staff = [authMiddleware,roleMiddleware(['Admin','HR'])];
const self = [authMiddleware,roleMiddleware(['Admin','HR','Manager','Employee']),moduleMiddleware(['Attendance'])];
router.get('/verification/settings',staff,verification.getSettings);
router.put('/verification/settings',staff,verification.saveSettings);
router.post('/verification/start',self,verification.start);
router.get('/verification/records/:id',self,verification.view);

// Employee actions
router.post('/punch-in', authMiddleware, roleMiddleware(['Employee','HR','Manager','Admin']),moduleMiddleware(['Attendance']), ctrl.punchIn);
router.post('/punch-out', authMiddleware, roleMiddleware(['Employee','HR','Manager','Admin']),moduleMiddleware(['Attendance']), ctrl.punchOut);
router.post('/break-start',authMiddleware,roleMiddleware(['Employee','HR','Manager','Admin']),moduleMiddleware(['Attendance']),ctrl.breakAction);
router.post('/break-end',authMiddleware,roleMiddleware(['Employee','HR','Manager','Admin']),moduleMiddleware(['Attendance']),ctrl.breakAction);
router.get('/me/today', authMiddleware, roleMiddleware(['Employee','HR','Manager','Admin']),moduleMiddleware(['Attendance']), ctrl.meToday);

router.get('/me/calendar', authMiddleware, roleMiddleware(['Employee','HR','Manager','Admin']), moduleMiddleware(['Attendance']), ctrl.personalCalendar);

// HR/Admin override/backfill
router.post('/admin/upsert', authMiddleware, roleMiddleware(['Admin','HR']), ctrl.adminUpsert);

// List (Managers can view)
router.get('/', authMiddleware, roleMiddleware(['Admin','HR','Manager','Employee']), ctrl.list);

module.exports = router;
