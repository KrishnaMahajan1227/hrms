// models/Payslip.js
const mongoose = require('mongoose');

const PayslipSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    runId: { type: mongoose.Schema.Types.ObjectId, ref: 'PayrollRun', required: true, index: true },
    cycleId: { type: mongoose.Schema.Types.ObjectId, ref: 'PayrollCycle', required: true, index: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },

    workingDays: { type: Number, default: 0 },
    payableDays: { type: Number, default: 0 },
    lopDays: { type: Number, default: 0 },
    otHours: { type: Number, default: 0 },

    // Earnings (monthly prorated)
    earnings: {
      basic: { type: Number, default: 0 },
      hra: { type: Number, default: 0 },
      special: { type: Number, default: 0 },
      allowances: { type: Number, default: 0 },
      overtime: { type: Number, default: 0 },
      gross: { type: Number, default: 0 },
    },

    // Deductions
    deductions: {
      pf: { type: Number, default: 0 },
      esi: { type: Number, default: 0 },
      pt: { type: Number, default: 0 },
      tds: { type: Number, default: 0 }, // placeholder/manual
      others: { type: Number, default: 0 },
      total: { type: Number, default: 0 },
    },

    netPay: { type: Number, default: 0 },

    // Snapshot reference info
    meta: {
      employeeName: String,
      department: String,
      designation: String,
      location: String,
      ptState: String,
      bank: {
        accountName: String,
        accountNo: String,
        ifsc: String,
        bankName: String,
        branch: String,
      },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Payslip', PayslipSchema);
