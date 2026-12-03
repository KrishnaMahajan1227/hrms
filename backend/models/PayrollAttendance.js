// models/PayrollAttendance.js
const mongoose = require('mongoose');

const PayrollAttendanceSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    cycleId: { type: mongoose.Schema.Types.ObjectId, ref: 'PayrollCycle', required: true, index: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },

    // snapshot numbers
    workingDays: { type: Number, default: 0 },
    presentDays: { type: Number, default: 0 },
    halfDays: { type: Number, default: 0 },
    leaveDays: { type: Number, default: 0 },
    lopDays: { type: Number, default: 0 },
    otHours: { type: Number, default: 0 }, // total OT hours (decimals)
    payableDays: { type: Number, default: 0 },

    // quality signals
    lateCount: { type: Number, default: 0 },
    earlyOutCount: { type: Number, default: 0 },
    absents: { type: Number, default: 0 },

    generatedAt: { type: Date, default: Date.now },
    remarks: { type: String, default: '' },
  },
  { timestamps: true }
);

PayrollAttendanceSchema.index({ tenantId: 1, cycleId: 1, employeeId: 1 }, { unique: true });

module.exports = mongoose.model('PayrollAttendance', PayrollAttendanceSchema);
