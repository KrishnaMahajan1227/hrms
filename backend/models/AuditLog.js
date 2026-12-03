const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema({
  tenantId: { type: String, required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  action: { type: String, required: true }, // e.g., 'created employee'
  details: { type: Object },
  createdAt: { type: Date, default: Date.now },
});

auditLogSchema.index({ tenantId:1, _id:-1 });

module.exports = mongoose.model('AuditLog', auditLogSchema);