const { temporaryAccess } = require('./platform');
const Employee = require('../models/Employee');
const User = require('../models/User');
const Audit = require('../models/AuditLog');
const { fail, roleModules } = require('./workforce');

function selectedModules(modules) {
  return [...new Set(modules.filter(item => roleModules.Admin.includes(item)))];
}

async function provisionEmployee(actor, input, session, allowExisting = false) {
  const { tenantId } = actor;
  const email = input.email.toLowerCase().trim();
  const { name, phone, designation, department, location } = input;
  let employee = await Employee.findOne({ tenantId, email }).collation({ locale: 'en', strength: 2 }).session(session);
  if (employee && !allowExisting) fail(409, 'An employee with this email already exists');
  let user = await User.findOne({ email }).session(session);
  if (input.userId && (!user || !user._id.equals(input.userId))) fail(400, 'Login account and profile email must match');
  if (user && user.tenantId !== tenantId) fail(409, 'Email is unavailable for this workspace');
  if (user && ((allowExisting && user.role !== 'Employee') ||
    (actor.role !== 'Admin' && ['Admin', 'HR'].includes(user.role)))) fail(403, 'This account is protected');
  if (employee?.userId && !user?._id.equals(employee.userId)) fail(409, 'Employee already has another login');
  let temporaryPassword = null;
  if (!user) {
    const temp = temporaryAccess();
    temporaryPassword = temp.password;
    user = new User({ tenantId, name, email, role: 'Employee', ...temp,
      modules: selectedModules(input.modules ?? roleModules.Employee) });
    await user.save({ session });
  }
  if (!employee || !employee.userId) {
    employee ||= new Employee({ tenantId, name, email, phone, designation, department, location });
    employee.userId = user._id;
    await employee.save({ session });
    await Audit.create([{ tenantId, userId: actor._id, action: 'provisioned employee', details: { employeeId: employee._id } }], { session });
  }
  return { employee, temporaryPassword };
}

module.exports = { provisionEmployee, selectedModules };
