const mongoose = require('mongoose');

const shiftAssignmentSchema = new mongoose.Schema({
  tenantId: { type: String, required: true, index: true },
  employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
  shiftId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shift', required: true, index: true },
  effectiveFrom: { type: Date, required: true },
  effectiveTo: { type: Date, default: null }, // null => open-ended
  createdAt: { type: Date, default: Date.now },
});

shiftAssignmentSchema.index({ tenantId: 1, employeeId: 1, effectiveFrom: 1 });
module.exports = mongoose.model('ShiftAssignment', shiftAssignmentSchema);
