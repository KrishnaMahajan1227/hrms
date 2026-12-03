// models/PayrollCycle.js
const mongoose = require('mongoose');

const PayrollCycleSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },

    // Month is 1..12
    month: { type: Number, min: 1, max: 12, required: true },
    year: { type: Number, min: 2000, required: true },

    status: {
      type: String,
      enum: ['Open', 'Closed'],
      default: 'Open',
      index: true,
    },

    // Calculation knobs (all optional, safe defaults)
    config: {
      defaultMonthlyBase: { type: Number, default: 0 }, // if employee doesn't have salary in profile
      overtimePerMinute: { type: Number, default: 0 },  // earning per overtime minute
      latePenaltyPerOccur: { type: Number, default: 0 },// deduction when isLate == true
      lopStrategy: { type: String, enum: ['perDay', 'proRate'], default: 'proRate' },
      halfDayFactor: { type: Number, default: 0.5 },    // Present=1, Half-Day=0.5
      // optional: treat "On-Leave" as paid
      paidStatuses: { type: [String], default: ['On-Leave'] },
    },

    openedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },

    // Quick totals (not mandatory)
    totals: {
      employees: { type: Number, default: 0 },
      gross: { type: Number, default: 0 },
      deductions: { type: Number, default: 0 },
      net: { type: Number, default: 0 },
    },
  },
  { timestamps: true }
);

PayrollCycleSchema.index({ tenantId: 1, month: 1, year: 1 }, { unique: true });

module.exports = mongoose.model('PayrollCycle', PayrollCycleSchema);
