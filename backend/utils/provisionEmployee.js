const { managerialTitle, accessForDesignation, validateManager } = require('./reporting');
const { temporaryAccess } = require('./platform');
const Employee = require('../models/Employee');
const User = require('../models/User');
const Audit = require('../models/AuditLog');
const { fail, roleModules, assignments } = require('./workforce');

const reportingEligible=(role,title)=>['Manager','HR','Admin'].includes(role) && managerialTitle(title);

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
  if (user && ((allowExisting && !['Employee','Manager'].includes(user.role)) ||
    (actor.role !== 'Admin' && ['Admin', 'HR'].includes(user.role)))) fail(403, 'This account is protected');
  if (employee?.userId && !user?._id.equals(employee.userId)) fail(409, 'Employee already has another login');
  if (actor.role !== 'Admin' && (input.hrAccess !== undefined || input.duty !== undefined || (managerialTitle(designation) && (!user || user.role === 'Employee')))) fail(403,'Only the company administrator can provision managerial or specialized access');
  if (user && await Employee.exists({tenantId,userId:user._id,...(employee && {_id:{$ne:employee._id}})}).session(session)) fail(409,'Login already belongs to another employee');
  if (allowExisting && employee?.userId && user) return {employee,temporaryPassword:null};
  const access = accessForDesignation(designation,user,input,actor.role);
  let temporaryPassword = null;
  if (!user) {
    const temp = temporaryAccess(); temporaryPassword = temp.password;
    user = new User({tenantId,name,email,...access,...temp,modules:selectedModules([...roleModules[access.role],...(assignments[access.duty]?.modules || []),...((actor.role === 'Admin' && input.modules) || [])])});
    await user.save({session});
  } else if (actor.role === 'Admin' && user.role !== 'Admin') {
    if (!reportingEligible(access.role,designation) && await Employee.exists({tenantId,managerUserId:user._id}).session(session)) fail(409,'Reassign direct reports first');
    const oldRole = user.role; const oldDuty = user.duty;
    if (oldRole !== access.role || (oldDuty || '') !== access.duty) {
      const extra = (user.modules || []).filter(m=>!roleModules[oldRole]?.includes(m) && !(assignments[oldDuty]?.modules || []).includes(m));
      Object.assign(user,access,{modules:selectedModules([...roleModules[access.role],...extra,...(assignments[access.duty]?.modules || [])])});
    }
    if (input.modules) user.modules=selectedModules([...roleModules[user.role],...(assignments[user.duty]?.modules || []),...input.modules]);
    if (user.isModified()) {user.sessionVersion=(user.sessionVersion || 0)+1; await user.save({session});}
  }
  if (!employee || !employee.userId) {
    employee ||= new Employee({ tenantId, name, email, phone, designation, department, location });
    employee.userId = user._id;
    if (input.managerUserId !== undefined) employee.managerUserId = await validateManager(tenantId,user._id,input.managerUserId,session);
    await employee.save({ session });
    await Audit.create([{ tenantId, userId: actor._id, action: 'provisioned employee', details: { employeeId: employee._id } }], { session });
  }
  return { employee, temporaryPassword };
}

module.exports = { provisionEmployee, selectedModules };
