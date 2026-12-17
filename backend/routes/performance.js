// routes/performance.js
const router = require('express').Router();

const { authMiddleware, roleMiddleware } = require('../middlewares/auth');
const moduleMiddleware = require('../middlewares/moduleMiddleware');
const ctrl = require('../controllers/performanceController');

// All performance routes require auth
router.use(authMiddleware);

/* ---------------- Employee (My pages) ---------------- */
router.use('/me', moduleMiddleware(['PerformanceEmployee']));
router.get('/me/goals', ctrl.listMyGoals);
router.post('/me/goals',ctrl.createGoal);
router.put('/me/goals/:id',ctrl.updateGoal);
router.get('/me/reviews', ctrl.myReviews);
// Employee self submit
router.put('/me/reviews/:id/self', ctrl.vReviewId, ctrl.vSelfSubmit, ctrl.submitSelf);

/* ---------------- Manager (Team) ---------------- */
const MANAGER_ONLY = roleMiddleware(['Manager', 'HR', 'Admin']);
router.use('/manager', moduleMiddleware(['PerformanceManager']), MANAGER_ONLY);
router.get('/manager/goals',ctrl.listGoals);
router.post('/manager/goals',ctrl.createGoal);
router.put('/manager/goals/:id',ctrl.updateGoal);
router.post('/manager/goals/:id/feedback',require('../controllers/goals').feedback);
router.get('/manager/reviews', ctrl.teamReviews);
router.get('/manager/cycles', ctrl.listCycles);
// Manager submits review (manager assessment)
router.put('/manager/reviews/:id/submit', ctrl.vReviewId, ctrl.vManagerSubmit, ctrl.submitManager);
// allow Managers to submit
router.put(
  '/manager/reviews/:id/manager',
  ctrl.vReviewId,
  ctrl.vManagerSubmit,
  ctrl.submitManager
);

/* ---------------- Peer (individual peer submission) ---------------- */
// Peers are regular employees participating in the cycle
router.use('/peers', moduleMiddleware(['PerformanceEmployee']));
router.put('/peers/reviews/:id/submit', ctrl.vReviewId, ctrl.vPeerSubmit, ctrl.submitPeer);

/* ---------------- HR/Admin (Admin) ---------------- */
const HR_ONLY = roleMiddleware(['HR', 'Admin']);
router.use('/admin', moduleMiddleware(['PerformanceAdmin']), HR_ONLY);
router.put('/admin/reviews/:id/manager', ctrl.vReviewId, ctrl.vManagerSubmit, ctrl.submitManager);

// Goals admin
router.post('/admin/goals', ctrl.vGoalCreate, ctrl.createGoal);
router.put('/admin/goals/:id', ctrl.vGoalId, ctrl.updateGoal); // ✅ fixed: no accidental create on update
router.get('/admin/goals', ctrl.listGoals);

// Cycles admin
router.post('/admin/cycles', ctrl.vCycleCreate, ctrl.createCycle);
router.get('/admin/cycles', ctrl.listCycles);
router.put('/admin/cycles/:id/open', ctrl.vCycleId, ctrl.openCycle);
router.put('/admin/cycles/:id/calibrate', ctrl.vCycleId, ctrl.moveToCalibration);
router.put('/admin/cycles/:id/close', ctrl.vCycleId, ctrl.closeCycle);

// Reviews admin (generate, peers, finalize)
router.post('/admin/cycles/:id/generate', ctrl.vGenerateReviews, ctrl.generateReviews);
router.put('/admin/reviews/:id/peers', ctrl.vReviewId, ctrl.vPeerAdd, ctrl.addPeers);
router.put('/admin/reviews/:id/finalize', ctrl.vReviewId, ctrl.vFinalize, ctrl.finalize);

// Analytics
router.get('/admin/analytics/distribution', ctrl.distribution);

// --- Admin/HR browse with filters ---
router.get('/admin/reviews', ctrl.adminListReviews); // ?cycleId=&employeeId=&status=

// --- Manager browse with filters (same handler; role-gated) ---
router.get('/manager/reviews/browse', ctrl.managerListReviews); // ?cycleId=&employeeId=&status=
// admin detail
router.get('/admin/reviews/:id', ctrl.vReviewId, ctrl.getReviewDetail);

// manager detail
router.get('/manager/reviews/:id', ctrl.vReviewId, ctrl.getReviewDetail);


module.exports = router;
