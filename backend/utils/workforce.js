const Employee = require('../models/Employee');

const selfModules = ['Attendance', 'LeaveManagement', 'Timesheets', 'Onboarding', 'Holidays', 'Payroll', 'PerformanceEmployee'];
const roleModules = {
  Employee: selfModules,
  Manager: [...selfModules, 'PerformanceManager', 'Shifts'],
  HR: require('../config/modules'),
  Admin: require('../config/modules'),
};

const assignments = require('../config/accessProfiles');
// Core self-service is available to every company user, including legacy accounts.
function effectiveModules(user) {
  const existing=Array.isArray(user.modules)?user.modules:[];
  if(user.role==='Superadmin') return existing;
  // Include the same baseline used at provisioning for older accounts too.
  const baseline=roleModules[user.role] || [];
  const duty=assignments[user.duty];
  return [...new Set([...existing,...baseline,...(duty?.role===user.role && duty.modules || [])])];
}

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

module.exports = { effectiveModules, assignments, roleModules, managerScope, fail, dayStart };
