const Employee = require('../models/Employee');
const Leave = require('../models/Leave');
const LeavePolicy = require('../models/LeavePolicy');

// Staff saved before this feature existed hold their 2026 balance.
const FIRST_YEAR = 2026;
const DEFAULTS = { casual: 10, sick: 7, maternity: 90, carryCasual: 0, carrySick: 0 };
const policyFor = async (tenantId, session) => ({ ...DEFAULTS, ...await LeavePolicy.findOne({ tenantId }).session(session || null).lean() });

// Days of next-year leave already promised, which the current balance has not paid for.
async function promised(tenantId, employeeId, leaveType, year, statuses, session) {
  const rows = await Leave.find({ tenantId, employeeId, leaveType, status: { $in: statuses },
    startDate: { $gte: new Date(year, 0, 1), $lt: new Date(year + 1, 0, 1) } }).session(session || null).lean();
  return rows.reduce((total, r) => total + (r.status !== 'Manager_Approved' || r.deferred ? r.chargedDays || 0 : 0), 0);
}

// Starts the new leave year once per employee. Safe to run repeatedly and in parallel.
async function rollover(tenantId, year = new Date().getFullYear()) {
  const stale = await Employee.find({ tenantId, $expr: { $lt: [{ $ifNull: ['$leaveYear', FIRST_YEAR] }, year] } })
    .select('leaveBalance leaveYear').lean();
  if (!stale.length) return;
  const policy = await policyFor(tenantId);
  for (const e of stale) {
    const next = {};
    for (const [type, carry] of [['casual', 'carryCasual'], ['sick', 'carrySick'], ['maternity', null]]) {
      const kept = carry ? Math.min(e.leaveBalance?.[type] ?? 0, policy[carry]) : 0;
      next['leaveBalance.' + type] = Math.max(0, policy[type] + kept - await promised(tenantId, e._id, type, year, ['Manager_Approved']));
    }
    await Employee.updateOne({ _id: e._id, tenantId, leaveYear: e.leaveYear ?? null }, { $set: { ...next, leaveYear: year } });
  }
}

const done = new Map();
async function ensureLeaveYear(tenantId) {
  const year = new Date().getFullYear();
  if (done.get(tenantId) === year) return;
  try { await rollover(tenantId, year); done.set(tenantId, year); }
  catch (error) { console.error('Leave year update failed:', error.name); }
}

module.exports = { rollover, ensureLeaveYear, policyFor, promised };
