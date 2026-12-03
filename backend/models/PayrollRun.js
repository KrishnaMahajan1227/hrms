// models/PayrollRun.js
const mongoose = require('mongoose');

const PayrollRunSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    cycleId: { type: mongoose.Schema.Types.ObjectId, ref: 'PayrollCycle', required: true, index: true },
    status: { type: String, enum: ['Computed', 'Finalized'], default: 'Computed' },
    computedAt: { type: Date, default: Date.now },
    computedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    note: { type: String, default: '' },
  },
  { timestamps: true }
);

PayrollRunSchema.index({ tenantId: 1, cycleId: 1 }, { unique: true });

module.exports = mongoose.model('PayrollRun', PayrollRunSchema);
