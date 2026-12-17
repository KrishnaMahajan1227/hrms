const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  tenantId: { type: String, required: true },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  body: { type: String, required: true, trim: true, maxlength: 2500 },
  kind: { type: String, enum: ['Notice', 'Reminder'], required: true },
  audience: { type: String, enum: ['People','Team','Department','Project','Everyone', 'Employee', 'Manager', 'HR', 'Admin', ...Object.keys(require('../config/accessProfiles'))], required: true },
  recipients: [{type:mongoose.Schema.Types.ObjectId,ref:'User'}],
  recipientCount: Number,
  readBy: [{type:mongoose.Schema.Types.ObjectId,ref:'User'}],
  publishAt: { type: Date, required: true },
  expiresAt: Date,
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });
schema.index({ tenantId: 1, publishAt: -1 });
module.exports = mongoose.model('Bulletin', schema);
