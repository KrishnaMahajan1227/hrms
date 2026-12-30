const mongoose = require('mongoose');

const leaveSchema = new mongoose.Schema({
  tenantId: { type: String, required: true },
  employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
  isHalfDay: Boolean, halfDaySession: String, chargedDays: Number,
  balanceVersion: Number, deferred: Boolean,
  decisionNote: String,
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  reason: { type: String, required: true },
  leaveType: { type: String, enum: ['casual', 'sick', 'maternity', 'wfh', 'on-duty'], required: true },
  status: { type: String, enum: ['Pending', 'HR_Approved', 'Manager_Approved', 'Rejected', 'Withdrawn'], default: 'Pending' },
  hrApprover: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  managerApprover: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  createdAt: { type: Date, default: Date.now },
});

leaveSchema.index({ tenantId:1, employeeId:1, createdAt:-1 });
leaveSchema.index({ tenantId:1, status:1, createdAt:1 });
leaveSchema.index({ tenantId:1, createdAt:-1 });
module.exports = mongoose.model('Leave', leaveSchema);