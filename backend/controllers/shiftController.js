const Employee = require('../models/Employee');
const Shift = require('../models/Shift');
const ShiftAssignment = require('../models/ShiftAssignment');

// Create shift
const createShift = async (req, res) => {
  const { tenantId } = req.user;
  const {
    name, startTime, endTime, gracePeriodMins = 15, isDefault = false,
  } = req.body;

  if (!name || !startTime || !endTime) {
    return res.status(400).json({ message: 'Name, start and end times are required' });
  }

  if (isDefault) {
    await Shift.updateMany({ tenantId, isDefault: true }, { $set: { isDefault: false } });
  }

  const row = await Shift.create({
    tenantId, name, startTime, endTime, gracePeriodMins, isDefault,
  });

  res.status(201).json(row);
};

// Update shift
const updateShift = async (req, res) => {
  const { tenantId } = req.user;
  const { id } = req.params;
  const payload = {};
  for (const field of ['name', 'startTime', 'endTime', 'gracePeriodMins', 'isDefault']) {
    if (Object.hasOwn(req.body, field)) payload[field] = req.body[field];
  }
  if (!await Shift.exists({ _id: id, tenantId })) {
    return res.status(404).json({ message: 'Shift not found' });
  }

  if (payload.isDefault) {
    await Shift.updateMany({ tenantId, isDefault: true }, { $set: { isDefault: false } });
  }

  const row = await Shift.findOneAndUpdate({ _id: id, tenantId }, { $set: payload }, { new: true, runValidators: true });
  if (!row) return res.status(404).json({ message: 'Shift not found' });
  res.json(row);
};

// List shifts
const listShifts = async (req, res) => {
  const { tenantId } = req.user;
  const rows = await Shift.find({ tenantId }).sort({ isDefault: -1, name: 1 });
  res.json(rows);
};

// Assign shift to employee
const assignShift = async (req, res) => {
  const { tenantId } = req.user;
  const { employeeId, shiftId, effectiveFrom, effectiveTo = null } = req.body;

  if (!employeeId || !shiftId || !effectiveFrom) {
    return res.status(400).json({ message: 'employeeId, shiftId, effectiveFrom required' });
  }

  const [employee, shift] = await Promise.all([
    Employee.exists({ _id: employeeId, tenantId }),
    Shift.exists({ _id: shiftId, tenantId }),
  ]);
  if (!employee || !shift) return res.status(404).json({ message: 'Employee or shift not found' });
  const from = new Date(effectiveFrom);
  const to = effectiveTo ? new Date(effectiveTo) : null;
  if (!Number.isFinite(+from) || (to && (!Number.isFinite(+to) || to < from))) {
    return res.status(400).json({ message: 'Invalid assignment date range' });
  }

  const row = await ShiftAssignment.create({
    tenantId, employeeId, shiftId, effectiveFrom: from, effectiveTo: to,
  });

  res.status(201).json(row);
};

// List assignments
const listAssignments = async (req, res) => {
  const { tenantId } = req.user;
  const rows = await ShiftAssignment.find({ tenantId })
    .populate('employeeId', 'name email')
    .populate('shiftId', 'name startTime endTime')
    .sort({ effectiveFrom: -1 });

  res.json(rows);
};

module.exports = {
  createShift,
  updateShift,
  listShifts,
  assignShift,
  listAssignments,
};
