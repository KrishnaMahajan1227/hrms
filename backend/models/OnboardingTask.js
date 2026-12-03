const mongoose = require('mongoose');

const OnboardingTaskSchema = new mongoose.Schema({
  tenantId:   { type: String, required: true, index: true },

  employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
  // You can also store candidateId if you want to pre-create before employee exists:
  candidateId:{ type: mongoose.Schema.Types.ObjectId, ref: 'Candidate', default: null },

  title:      { type: String, required: true },
  description:{ type: String, default: '' },
  category:   { type: String, default: '' }, // HR, IT, Finance, Admin
  dueDate:    { type: Date, default: null },

  status:     { type: String, enum: ['Pending','Done'], default: 'Pending', index: true },
  assigneeUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },

  createdBy:  { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

OnboardingTaskSchema.index({ tenantId: 1, employeeId: 1, status: 1 });

module.exports = mongoose.model('OnboardingTask', OnboardingTaskSchema);
