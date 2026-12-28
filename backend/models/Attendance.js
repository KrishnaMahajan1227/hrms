const mongoose = require('mongoose');

const attendanceSchema = new mongoose.Schema({
  tenantId: { type: String, required: true, index: true },
  employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },

  // date normalized to 00:00:00.000
  date: { type: Date, required: true, index: true },

  verifiedUntil: Date,
  clockIn: { type: Date },
  clockOut: { type: Date },
  breaks: [{start:{type:Date,required:true},end:{type:Date,default:null},kind:{type:String,enum:['lunch','short']}}],
  breakMinutes:{type:Number,default:0,min:0},

  method: { type: String, enum: ['web', 'mobile', 'biometric', 'admin'], default: 'web' },
  location: { type: String, default: '' },

  status: { type: String, enum: ['Present', 'Absent', 'Half-Day', 'On-Leave'], default: 'Absent' },
  hoursWorked: { type: Number, default: 0 }, // decimal hours

  // extras for corporate reporting
  earlyOut: { type: Boolean, default: false },
  isLate: { type: Boolean, default: false },
  overtimeMins: { type: Number, default: 0 },

  notes: { type: String, default: '' },
}, { timestamps: true });

// Ensure 1 record per employee per date
attendanceSchema.index({ tenantId: 1, employeeId: 1, date: 1 }, { unique: true });

attendanceSchema.index({ tenantId:1, date:-1, _id:-1 });
attendanceSchema.index({ tenantId:1, employeeId:1, clockOut:1, clockIn:-1 });
module.exports = mongoose.model('Attendance', attendanceSchema);
