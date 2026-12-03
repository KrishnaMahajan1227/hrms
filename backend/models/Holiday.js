// backend/models/Holiday.js
const mongoose = require('mongoose');

const holidaySchema = new mongoose.Schema({
  tenantId: { type: String, required: true, index: true },
  name: { type: String, required: true },
  // Calendar date at midnight in the configured business timezone.
  date: { type: Date, required: true, index: true },
  // Optional: restrict by location name from Location collection; empty/null means "all locations"
  location: { type: String, default: '' },
  isOptional: { type: Boolean, default: false },
  bookingRevision: { type: Number, default: 0, select: false },
  createdAt: { type: Date, default: Date.now },
});

holidaySchema.index({ tenantId: 1, date: 1, location: 1 }, { unique: false });

module.exports = mongoose.model('Holiday', holidaySchema);
