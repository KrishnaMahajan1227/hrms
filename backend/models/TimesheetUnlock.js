const mongoose = require('mongoose');
const Id = mongoose.Schema.Types.ObjectId;
const schema = new mongoose.Schema({
  tenantId: { type: String, required: true },
  employeeId: { type: Id, ref: 'Employee', required: true },
  dates: { type: [String], required: true },
  reason: { type: String, required: true, maxlength: 1000 },
  status: { type: String, enum: ['Pending', 'Approved', 'Rejected'], default: 'Pending' },
  decisionNote: { type: String, default: '' },
  decidedBy: { type: Id, ref: 'User' },
  openUntil: Date,
}, { timestamps: true });
schema.index({ tenantId: 1, employeeId: 1, createdAt: -1 });
schema.index({ tenantId: 1, status: 1 });
module.exports = mongoose.model('TimesheetUnlock', schema);
