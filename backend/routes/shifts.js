const express = require('express');
const router = express.Router();
const { authMiddleware, roleMiddleware } = require('../middlewares/auth');
const ctrl = require('../controllers/shiftController');

// Shifts
router.post('/', authMiddleware, roleMiddleware(['Admin','HR']), ctrl.createShift);
router.put('/:id', authMiddleware, roleMiddleware(['Admin','HR']), ctrl.updateShift);
router.get('/', authMiddleware, roleMiddleware(['Admin','HR','Manager']), ctrl.listShifts);

// Assignments
router.post('/assign', authMiddleware, roleMiddleware(['Admin','HR']), ctrl.assignShift);
router.get('/assign', authMiddleware, roleMiddleware(['Admin','HR','Manager']), ctrl.listAssignments);

module.exports = router;
