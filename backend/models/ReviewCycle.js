// models/ReviewCycle.js
const mongoose = require('mongoose');

const ReviewCycleSchema = new mongoose.Schema({
  tenantId: { type: String, required: true, index: true },
  name: { type: String, required: true },
  periodStart: { type: Date, required: true },
  periodEnd: { type: Date, required: true },

  templateId: { type: mongoose.Schema.Types.ObjectId, ref: 'ReviewTemplate', required: true },

  status: {
    type: String,
    enum: ['Draft', 'Open', 'Calibration', 'Closed'],
    default: 'Draft'
  },

  visibility: {
    selfCanViewFinal: { type: Boolean, default: true },
  },
}, { timestamps: true });

ReviewCycleSchema.index({ tenantId: 1, status: 1 });

// 👇 key fix
module.exports = mongoose.models.ReviewCycle || mongoose.model('ReviewCycle', ReviewCycleSchema);
