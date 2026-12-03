const Cycle = require('../models/PayrollCycle');
const Employee = require('../models/Employee');
const { fail } = require('./workforce');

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

module.exports = { lockSchedule, requireOpenPeriod };
