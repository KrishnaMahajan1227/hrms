const router = require('express').Router();
const { authMiddleware, roleMiddleware } = require('../middlewares/auth');
const c = require('../controllers/timesheetController');

const everyone = [authMiddleware, roleMiddleware(['Employee','HR','Manager','Admin'])];
const reviewers = [authMiddleware, roleMiddleware(['HR','Manager','Admin'])];

const leaders = [authMiddleware, roleMiddleware(['Manager','Admin'])];
router.get('/report', leaders, require('../controllers/timesheetReport').report);
const weeks = require('../controllers/weekApproval');
router.post('/bulk-approve', reviewers, weeks.decide);
router.post('/bulk-reject', reviewers, weeks.decide);
router.post('/:id/submit', everyone, weeks.submit);
router.get('/', everyone, c.validateList, c.listTimesheets);
router.put('/day', everyone, c.saveDay);
router.get('/assigned', leaders, c.assignedTasks);
router.get('/open', everyone, c.openDays);
router.post('/requests', everyone, c.requestChange);
router.get('/requests', reviewers, c.listRequests);
router.put('/requests/:id', reviewers, c.decideRequest);
router.get('/analytics', leaders, c.listAnalytics);

module.exports = router;
