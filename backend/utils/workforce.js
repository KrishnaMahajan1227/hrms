const Employee = require('../models/Employee');

const selfModules = ['Attendance', 'LeaveManagement', 'Timesheets', 'Onboarding', 'Holidays', 'Payroll', 'PerformanceEmployee'];
const roleModules = {
  Employee: selfModules,
  Manager: [...selfModules, 'PerformanceManager', 'Shifts'],
  HR: require('../config/modules'),
  Admin: require('../config/modules'),
};

const assignments = require('../config/accessProfiles');

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

// Callers combine this constraint with their own filters using $and.
async function managerScope(user, includeSelf = false) {
  if (user.role !== 'Manager') return {};
  const ids = await Employee.distinct('_id', { tenantId: user.tenantId, managerUserId: user._id });
  if (includeSelf && user.employeeId) ids.push(user.employeeId);
  return { employeeId: { $in: ids } };
}

function dayStart(value = new Date()) {
  const date = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(value + 'T00:00:00') : new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

module.exports = { assignments, roleModules, managerScope, fail, dayStart };
