const Cycle = require('../models/PayrollCycle');
const Employee = require('../models/Employee');
const { fail, dayStart } = require('./workforce');
const Leave = require('../models/Leave');

async function requireOpenPeriod(tenantId, start, end = start, session = null) {
  const monthKey = date => date.getFullYear() * 12 + date.getMonth() + 1;
  const value = { $add: [{ $multiply: ['$year', 12] }, '$month'] };
  const closed = await Cycle.exists({ tenantId, status: 'Closed', year: { $gte: start.getFullYear(), $lte: end.getFullYear() },
    $expr: { $and: [{ $gte: [value, monthKey(start)] }, { $lte: [value, monthKey(end)] }] } }).session(session);
  if (closed) fail(409, 'Payroll has closed for this period');
}

// Serialise requests for one employee so concurrent submissions cannot reserve overlapping days.
async function lockSchedule(tenantId, employeeId, session) {
  const employee = await Employee.findOneAndUpdate({ tenantId, _id: employeeId }, { $inc: { scheduleRevision: 1 } }, { session, new: true });
  if (!employee) fail(404, 'Employee not found');
  return employee;
}

// Read the approval itself. Today's attendance row may not exist until the nightly job.
async function approvedLeave(tenantId, employeeId, date) {
  // Legacy dates can be UTC midnight instead of local midnight.
  const start=dayStart(date), next=new Date(start);
  next.setDate(next.getDate()+1);
  const leaves=await Leave.find({ tenantId, employeeId, status:'Manager_Approved',
    startDate:{$lt:next}, endDate:{$gte:start} }).select('leaveType isHalfDay').lean();
  return leaves.find(fullAbsence) || leaves[0] || null;
}
function fullAbsence(leave) {
  return Boolean(leave && !leave.isHalfDay && !['wfh','on-duty'].includes(leave.leaveType));
}
async function checkWorkingDay(tenantId, employeeId, date) {
  const leave = await approvedLeave(tenantId,employeeId,date);
  if (fullAbsence(leave)) fail(409,'Approved full-day leave covers this date. Contact HR if the leave has changed.');
  return leave;
}
module.exports = { lockSchedule, requireOpenPeriod, approvedLeave, fullAbsence, checkWorkingDay };
