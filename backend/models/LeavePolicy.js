const mongoose = require('mongoose');
const days = def => ({ type: Number, default: def, min: 0, max: 366 });
// One per company, set by the Admin. carry* = most unused days that move to the next year.
module.exports = mongoose.model('LeavePolicy', new mongoose.Schema({
  tenantId: { type: String, required: true, unique: true },
  casual: days(10), sick: days(7), maternity: days(90), carryCasual: days(0), carrySick: days(0),
}, { timestamps: true }));
