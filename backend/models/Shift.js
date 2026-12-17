const mongoose = require('mongoose');

const shiftSchema = new mongoose.Schema({
  tenantId: { type: String, required: true, index: true },
  name: { type: String, required: true },          // e.g. "Day Shift"
  startTime: { type: String, required: true },     // "09:00" (24h)
  endTime: { type: String, required: true },       // "17:00"
  isDefault: { type:Boolean, default:false },
  gracePeriodMins: { type: Number, default: 15 },  // late grace period
  location: { type: String, default: '' },         // optional: office/site

  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

shiftSchema.index({ tenantId: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('Shift', shiftSchema);
