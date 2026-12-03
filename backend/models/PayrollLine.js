// models/PayrollLine.js
const mongoose = require('mongoose');

const MoneyComp = new mongoose.Schema(
  {
    code: { type: String, required: true },  // e.g. BASIC / HRA / OT / LATE / LOP
    label: { type: String, required: true }, // human label
    amount: { type: Number, required: true, default: 0 }, // positive number
  },
  { _id: false }
);

const PayrollLineSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    cycleId: { type: mongoose.Schema.Types.ObjectId, ref: 'PayrollCycle', required: true, index: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },

    // Attendance summary for the month
    stats: {
      presentDays: { type: Number, default: 0 },
      halfDays: { type: Number, default: 0 },
      leaveDays: { type: Number, default: 0 }, // paid leaves (e.g. On-Leave)
      absentDays: { type: Number, default: 0 }, // unpaid (e.g. Absent)
      isLateCount: { type: Number, default: 0 },
      overtimeMins: { type: Number, default: 0 },
      totalHours: { type: Number, default: 0 },
      monthWorkdays: { type: Number, default: 0 }, // weekdays minus holidays
      payableDays: { type: Number, default: 0 },   // present + 0.5*half + paid leaves
    },

    // Money
    monthlyBase: { type: Number, default: 0 }, // base used for pro-rate
    earnings: { type: [MoneyComp], default: [] },
    deductions: { type: [MoneyComp], default: [] },
    gross: { type: Number, default: 0 },
    totalDeductions: { type: Number, default: 0 },
    net: { type: Number, default: 0 },

    payrollVersion: Number,
    adjusted: Boolean,
    // Notes / adjustments
    notes: { type: String, default: '' },
    locked: { type: Boolean, default: false }, // after cycle close
  },
  { timestamps: true }
);

PayrollLineSchema.index({ tenantId: 1, cycleId: 1, employeeId: 1 }, { unique: true });

module.exports = mongoose.model('PayrollLine', PayrollLineSchema);
