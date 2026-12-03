// models/SalaryStructure.js
const mongoose = require('mongoose');

const AllowanceSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    amountMonthly: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const SalaryStructureSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },

    // Effective window – pick the one that covers the payroll month
    effectiveFrom: { type: Date, required: true },
    effectiveTo: { type: Date }, // optional (open-ended)

    // Either give monthly components directly, or set ctcAnnual and components; we use monthly numbers.
    ctcAnnual: { type: Number }, // optional

    // Monthly components (₹ per month)
    basicMonthly: { type: Number, required: true, min: 0 },
    hraMonthly: { type: Number, required: true, min: 0 },
    specialMonthly: { type: Number, required: true, min: 0 },
    allowances: { type: [AllowanceSchema], default: [] },

    // Policy flags
    pfEligible: { type: Boolean, default: true },
    esiEligible: { type: Boolean, default: false },
    ptState: { type: String, default: '' }, // e.g., 'MH','KA','WB','TN'

    // Overtime
    otRatePerHour: { type: Number, default: 0 }, // ₹ per hour

    // Bank (optional)
    bank: {
      accountName: String,
      accountNo: String,
      ifsc: String,
      bankName: String,
      branch: String,
    },
  },
  { timestamps: true }
);

SalaryStructureSchema.index({ tenantId: 1, employeeId: 1, effectiveFrom: 1 });

module.exports = mongoose.model('SalaryStructure', SalaryStructureSchema);
