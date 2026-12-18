const mongoose = require('mongoose');
const { ObjectId } = mongoose.Schema.Types;
const schema = new mongoose.Schema({
  tenantId: { type: String, required: true },
  employeeId: { type: ObjectId, ref: 'Employee', required: true },
  kind: { type: String, enum: ['Regularisation', 'Optional holiday'], required: true },
  date: { type: Date, required: true },
  holidayId: { type: ObjectId, ref: 'Holiday' },
  clockIn: Date,
  clockOut: Date,
  reason: { type: String, required: true, maxlength: 1000 },
  status: { type: String, enum: ['Pending', 'Approved', 'Rejected', 'Withdrawn'], default: 'Pending' },
  active: { type: Boolean, default: true },
  reviewedBy: { type: ObjectId, ref: 'User' },
  decisionNote: { type: String, maxlength: 1000 },
  reviewedAt: Date,
}, { timestamps: true });
schema.index({ tenantId: 1, employeeId: 1, date: 1 }, { unique: true, partialFilterExpression: { active: true } });
schema.index({ tenantId:1, status:1, createdAt:1 });
schema.index({ tenantId:1, employeeId:1, createdAt:-1 });
module.exports = mongoose.model('WorkRequest', schema);
