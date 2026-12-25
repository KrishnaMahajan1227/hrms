const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  tenantId: { type: String, required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  message: { type: String, required: true },
  type: { type: String, enum: ['LeaveRequest', 'LeaveStatus', 'TimesheetRequest', 'Application'], required: true },
  relatedId: { type: mongoose.Schema.Types.ObjectId, required: true }, // The record this is about
  read: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
});

notificationSchema.index({ tenantId:1, userId:1, read:1, createdAt:-1 });
module.exports = mongoose.model('Notification', notificationSchema);