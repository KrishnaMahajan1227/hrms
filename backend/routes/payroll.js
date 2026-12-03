// backend/routes/payroll.js
const router = require('express').Router();

const { authMiddleware, roleMiddleware } = require('../middlewares/auth');

const ctrl = require('../controllers/payrollController');
const engine = require('../controllers/payrollEngineController');
const salary = require('../controllers/salaryStructureController');

router.use(authMiddleware);
const payrollModules = ['Payroll', 'PayrollRun', 'PayrollClose', 'SalaryStructure'];
const hasPayroll = (req, res, next) => {
  const privileged = ['Admin', 'HR'].includes(req.user.role);
  const allowed = privileged ? [...payrollModules, 'Attendance'] : ['Payroll', 'Attendance'];
  if (allowed.some(module => req.user.modules.includes(module))) return next();
  res.status(403).json({ message: 'Payroll access is required' });
};
router.use(hasPayroll);

const HR_ONLY = roleMiddleware(['HR', 'Admin'], ['Payroll specialist']);

// Cycles & lines
router.post('/cycles/open', HR_ONLY, ctrl.openCycleVal, ctrl.openCycle);
router.get('/cycles', HR_ONLY, ctrl.listCycles);
router.get('/cycles/:id/summary', HR_ONLY, ctrl.getSummary);
router.put('/lines/:id', HR_ONLY, ctrl.updateLineVal, ctrl.updateLine);
router.post('/cycles/:id/close', HR_ONLY, ctrl.closeCycle);
router.get('/cycles/:id/export', ctrl.exportCSV);
router.get('/cycles/:id/export-pdf', ctrl.exportPDF);
router.post('/cycles/:id/rebuild', HR_ONLY, ctrl.rebuildLines);
router.get('/anomalies', HR_ONLY, ctrl.anomaliesVal, ctrl.anomalies);

// Self overview (optional)
router.get('/my', ctrl.myLines);

// Payroll engine
router.post('/run/:cycleId/compute', HR_ONLY, engine.computeVal, engine.computeRun);
router.get('/run/:runId/payslips', HR_ONLY, engine.runIdVal, engine.listPayslips);
router.get('/run/:runId/export', HR_ONLY, engine.runIdVal, engine.exportRegister);
router.get('/payslips/:id/pdf', engine.payslipIdVal, engine.payslipPdf);

// Salary Structure management
router.get('/salary-structures', HR_ONLY, salary.listVal, salary.list);
router.post('/salary-structures', HR_ONLY, salary.validateUpsert, salary.upsert);

module.exports = router;
