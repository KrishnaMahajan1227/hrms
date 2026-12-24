const mongoose = require('mongoose');

const TimesheetEntrySchema = new mongoose.Schema({
  day: { type: Number, min: 0, max: 6, required: true }, // 0=Mon ... 6=Sun
  projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Project' },
  taskId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProjectTask' },
  project: { type: String, default: '' },                 // optional free text / project code
  task: { type: String, default: '' },
  start: String, end: String,                             // 24h HH:MM
  hours: { type: Number, min: 0, max: 24, default: 0 },
  isBreak: Boolean,                                       // listed, never counted
  auto: Boolean,                                          // copied from the punch breaks
  billedHours: { type: Number, min: 0, max: 24 },
  notes: { type: String, default: '' },
}, { _id: false });

const TimesheetSchema = new mongoose.Schema({
  tenantId: { type: String, required: true, index: true },
  employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },

  // normalize to Monday 00:00:00.000 of that ISO week
  weekStart: { type: Date, required: true, index: true },

  entries: { type: [TimesheetEntrySchema], default: [] }, // up to 7 entries (one per day); can be multiple per day if you prefer later
  totalHours: { type: Number, default: 0 },

  status: { type: String, enum: ['Draft','Pending','Approved','Rejected'], default: 'Pending', index: true },
  approverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  rejectReason: { type: String, default: '' },
}, { timestamps: true });

TimesheetSchema.index({ tenantId: 1, employeeId: 1, weekStart: 1 }, { unique: true });

TimesheetSchema.index({ tenantId:1, status:1, weekStart:1 });
TimesheetSchema.index({ tenantId:1, weekStart:1 });
TimesheetSchema.index({ tenantId:1, 'entries.taskId':1 });
module.exports = mongoose.model('Timesheet', TimesheetSchema);
