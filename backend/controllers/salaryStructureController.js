// backend/controllers/salaryStructureController.js
const { body, validationResult, query } = require('express-validator');
const SalaryStructure = require('../models/SalaryStructure');
const Employee = require('../models/Employee');
const AuditLog = require('../models/AuditLog');

const validateUpsert = [
  body('employeeId').isMongoId().withMessage('Valid employeeId is required'),
  body('effectiveFrom').isISO8601().withMessage('effectiveFrom date (YYYY-MM-DD) is required'),
  body('basicMonthly').isFloat({ min: 0 }).withMessage('basicMonthly must be >= 0'),
  body('hraMonthly').optional().isFloat({ min: 0 }).withMessage('hraMonthly must be >= 0'),
  body('specialMonthly').optional().isFloat({ min: 0 }).withMessage('specialMonthly must be >= 0'),
  body('otRatePerHour').optional().isFloat({ min: 0 }).withMessage('otRatePerHour must be >= 0'),
];

const listVal = [
  query('employeeId').optional().isMongoId().withMessage('employeeId must be valid'),
];

const upsert = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { tenantId, _id: userId } = req.user;
  const {
    employeeId, effectiveFrom, effectiveTo = null,
    basicMonthly = 0, hraMonthly = 0, specialMonthly = 0,
    allowances = [], pfEligible = false, esiEligible = false,
    ptState = '', bank = {}, otRatePerHour = 0,
  } = req.body;

  const emp = await Employee.findOne({ _id: employeeId, tenantId });
  if (!emp) return res.status(404).json({ message: 'Employee not found' });

  const payload = {
    tenantId,
    employeeId,
    effectiveFrom: new Date(effectiveFrom),
    effectiveTo: effectiveTo ? new Date(effectiveTo) : null,
    basicMonthly: Number(basicMonthly) || 0,
    hraMonthly: Number(hraMonthly) || 0,
    specialMonthly: Number(specialMonthly) || 0,
    allowances: Array.isArray(allowances) ? allowances.map(a => ({
      name: a.name || '',
      amountMonthly: Number(a.amountMonthly) || 0
    })) : [],
    pfEligible: !!pfEligible,
    esiEligible: !!esiEligible,
    ptState: ptState || '',
    bank: bank || {},
    otRatePerHour: Number(otRatePerHour) || 0,
  };

  // Keep history: create a new row (don’t overwrite older effective periods)
  const doc = await SalaryStructure.create(payload);

  await new AuditLog({
    tenantId,
    userId,
    action: 'upsert salary structure',
    details: { employeeId, structureId: doc._id }
  }).save();

  res.status(201).json(doc);
};

const list = async (req, res) => {
  const { tenantId } = req.user;
  const { employeeId } = req.query;

  const q = { tenantId };
  if (employeeId) q.employeeId = employeeId;

  const rows = await SalaryStructure.find(q)
    .populate('employeeId', 'name email department designation')
    .sort({ effectiveFrom: -1 })
    .lean();

  res.json(rows);
};

module.exports = {
  validateUpsert,
  listVal,
  upsert,
  list,
};
