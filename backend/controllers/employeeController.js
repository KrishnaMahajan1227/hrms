const {placementDirectory,checkPlacement}=require('../utils/employeePlacement');
const Employee = require('../models/Employee');
const AuditLog = require('../models/AuditLog');
const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const mongoose = require('mongoose');
const { provisionEmployee, selectedModules } = require('../utils/provisionEmployee');
const { reportingRoles, managerialTitle, roleForDesignation, accessForDesignation, eligibleManagers, validateManager } = require('../utils/reporting');
const { roleModules, assignments } = require('../utils/workforce');
const { fail } = require('../utils/workforce');

// Validations
const validateEmployee = [
  body('name').isString().notEmpty().withMessage('Name is required'),
  body('email').isEmail().withMessage('Valid email is required'),
  body('phone').optional().isString().withMessage('Phone must be a string'),
  body('designation').isString().notEmpty().withMessage('Designation is required'),
  body('department').isString().notEmpty().withMessage('Department is required'),
  body('location').isString().notEmpty().withMessage('Location is required'),
  body('userId').optional({ nullable: true, checkFalsy: true }).isMongoId().withMessage('Valid user ID is required'),
  body('modules').optional().isArray().withMessage('Modules must be an array'),
  body('disabled').optional().isBoolean({strict:true}).withMessage('Invalid account status'),
  body('hrAccess').optional().isBoolean({strict:true}).withMessage('Invalid HR access option'),
  body('duty').optional().isString().withMessage('Invalid access profile'),
];

// The authenticated account supplies identity and tenant. Completing a profile never changes access.
const completeOwnProfile = async (req,res) => {
  const { tenantId, _id:userId } = req.user;
  const existing = () => Employee.findOne({ tenantId, userId }).select('_id');
  const linked = await existing();
  if (linked) return res.json({employeeId:linked._id});
  const details = {};
  for (const field of ['department','designation','location']) {
    const value = req.body?.[field];
    if (typeof value!=='string' || !value.trim() || value.trim().length>120) fail(400,'Enter a valid '+field+'.');
    details[field] = value.trim();
  }
  const {departments} = await placementDirectory(tenantId);
  if (!departments.some(d=>d.name===details.department && d.designations.includes(details.designation)))
    fail(400,'Select a designation available in this department.');
  try {
    const employeeId = await mongoose.connection.transaction(async session => {
      const account = await User.findOne({_id:userId,tenantId,disabled:{$ne:true}}).session(session);
      if (!account) fail(403,'Account unavailable.');
      const employee = await existing().session(session);
      if (employee) return employee._id;
      const [row] = await Employee.create([{ ...details,tenantId,userId,name:account.name,email:account.email }],{session});
      await AuditLog.create([{tenantId,userId,action:'completed own employee profile',details:{employeeId:row._id}}],{session});
      return row._id;
    });
    res.json({employeeId});
  } catch (error) {
    if (error.code!==11000) throw error;
    const employee = await existing();
    if (!employee) fail(409,'An employee record already uses this email. Ask HR to link the existing record.');
    res.json({employeeId:employee._id});
  }
};

const createEmployee = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
  await checkPlacement(req.user.tenantId,req.body.department,req.body.designation);
  const result = await mongoose.connection.transaction(session => provisionEmployee(req.user, req.body, session));
  res.set('Cache-Control', 'no-store').status(201).json(result);
};

const getEmployees = async (req, res) => {
  const { tenantId } = req.user;
  try {
    if (req.query.fields === 'names') {
      return res.json(await Employee.find({tenantId}).select('name email').lean());
    }
    // populate email + modules for edit form prefill
    const employees = await Employee.find({ tenantId }).populate('userId', 'email modules role disabled duty');
    if (req.user.role==='Admin' && employees.some(e=>e.userId?.role==='Employee' && !e.userId.disabled && managerialTitle(e.designation)))
      res.set('X-HR-Check-Reporting','1');
    res.json(employees);
  } catch (error) {
    console.error('Error fetching employees:', error.name);
    res.status(500).json({ message: 'Server error' });
  }
};

const getEmployeeById = async (req, res) => {
  const { tenantId } = req.user;
  const { id } = req.params;
  try {
    const employee = await Employee.findOne({ _id: id, tenantId }).populate('userId', 'email modules role disabled duty');
    if (!employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }
    res.json(employee);
  } catch (error) {
    console.error('Error fetching employee:', error.name);
    res.status(500).json({ message: 'Server error' });
  }
};

const updateEmployee = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { tenantId, role, _id: actorId } = req.user;
  const { name, phone, designation, department, location, userId, modules } = req.body;
  const email = req.body.email.trim().toLowerCase();
  let temporaryPassword = null;
  const record = await mongoose.connection.transaction(async session => {
    const employee = await Employee.findOne({ _id: req.params.id, tenantId }).session(session);
    if (!employee) fail(404, 'Employee not found');
    if (employee.userId && userId && !employee.userId.equals(userId)) fail(409, 'A login is already linked');
    if(employee.department!==department || employee.designation!==designation) await checkPlacement(tenantId,department,designation);
    let linkedId = employee.userId || userId;
    if (!linkedId) {
      const existing = await User.findOne({email}).session(session);
      if (existing && existing.tenantId !== tenantId) fail(409,'Email is unavailable for this workspace');
      if (existing && await Employee.exists({tenantId,userId:existing._id,_id:{$ne:employee._id}}).session(session)) fail(409,'Login already belongs to another employee');
      if (existing) linkedId = existing._id;
      else {
        const temp = require('../utils/platform').temporaryAccess();
        temporaryPassword = temp.password;
        const [account] = await User.create([{tenantId,name,email,...temp,role:'Employee',modules:roleModules.Employee}],{session});
        linkedId = account._id;
      }
    }
    if (linkedId) {
      const user = await User.findOne({ _id: linkedId, tenantId }).session(session);
      if (!user || (!employee.userId && user.email !== email) || (!employee.userId && await Employee.exists({tenantId,userId:user._id,_id:{$ne:employee._id}}).session(session))) fail(400, 'Login account and profile email must match');
      if (role !== 'Admin' && ['HR','Admin'].includes(user.role)) fail(403, 'This account is protected');
      if (email !== user.email) user.sessionVersion = (user.sessionVersion || 0) + 1;
      Object.assign(user, { name, email });
      const oldRole = user.role;
      const titleChanged = employee.designation !== designation;
      const access = accessForDesignation(designation,user,req.body,role);
      const nextRole = access.role;
      if (role !== 'Admin' && (req.body.hrAccess !== undefined || req.body.duty !== undefined)) fail(403,'Only the company administrator can change access profiles');
      if (role !== 'Admin' && ((titleChanged && roleForDesignation(designation) !== roleForDesignation(employee.designation)) || (managerialTitle(designation) && oldRole === 'Employee'))) fail(403,'Only the company administrator can change managerial designation');
      const nextDisabled = req.body.disabled === undefined ? !!user.disabled : req.body.disabled;
      if (role !== 'Admin' && nextDisabled !== !!user.disabled) fail(403,'Only the company administrator can change account status');
      if(nextRole!==oldRole||nextDisabled!==!!user.disabled)await require('../utils/projectRules').requireReassignment(tenantId,employee._id,user._id,nextRole,nextDisabled,session);
      if ((oldRole === 'Admin' || String(user._id) === String(actorId)) && (nextDisabled !== !!user.disabled || nextRole !== oldRole)) fail(403,'This account is protected');
      if ((nextDisabled || !managerialTitle(designation) || !reportingRoles.includes(nextRole)) && await Employee.exists({tenantId,managerUserId:user._id}).session(session)) fail(409,'Reassign direct reports before changing this manager’s designation or account status');
      if (nextRole !== oldRole || access.duty !== (user.duty || '')) {
        const previousDutyModules = assignments[user.duty]?.modules || [];
        const extra = (user.modules || []).filter(m=>!roleModules[oldRole]?.includes(m) && !previousDutyModules.includes(m));
        user.role = nextRole; user.duty = access.duty;
        user.modules = selectedModules([...roleModules[nextRole], ...extra, ...(assignments[user.duty]?.modules || [])]);
      }
      if (modules && role === 'Admin' && !['Admin','HR'].includes(user.role)) user.modules = selectedModules([...roleModules[user.role], ...modules]);
      user.disabled = nextDisabled;
      if (user.isModified('role') || user.isModified('duty') || user.isModified('disabled') || user.isModified('modules')) user.sessionVersion = (user.sessionVersion || 0) + 1;
      await user.save({ session });
      employee.userId = user._id;
    }
    if (req.body.managerUserId !== undefined) employee.managerUserId = await validateManager(tenantId,employee.userId,req.body.managerUserId,session);
    Object.assign(employee, { name, email, phone, designation, department, location });
    await employee.save({ session });
    await AuditLog.create([{ tenantId, userId: actorId, action: 'updated employee', details: { employeeId: employee._id } }], { session });
    return employee.populate('userId', 'email modules role disabled duty');
  });
  res.set('Cache-Control','no-store').json(temporaryPassword ? {employee:record,temporaryPassword} : record);
};

const deleteEmployee = async (req, res) => {
  const exists = await Employee.exists({ _id: req.params.id, tenantId: req.user.tenantId });
  res.status(exists ? 409 : 404).json({ message: exists ? 'Disable the login in Employee Directory to preserve HR records' : 'Employee not found' });
};

const getEmployeeAnalytics = async (req, res) => {
  const { tenantId } = req.user;
  try {
    const totalEmployees = await Employee.countDocuments({ tenantId });
    res.json({ totalEmployees });
  } catch (error) {
    console.error('Error fetching analytics:', error.name);
    res.status(500).json({ message: 'Server error' });
  }
};

const getEmployeeMe = async (req, res) => {
  const { tenantId, employeeId } = req.user;
  try {
    if (!employeeId) return res.status(404).json({ message: 'Employee profile not linked' });
    const employee = await Employee.findOne({ _id: employeeId, tenantId }).populate('userId', 'email modules role disabled duty');
    if (!employee) return res.status(404).json({ message: 'Employee not found' });
    const own = employee.toObject();
    delete own.leaveBalance?.maternity;
    res.json(own);
  } catch (error) {
    console.error('Error fetching employee:', error.name);
    res.status(500).json({ message: 'Server error' });
  }
};

// Only administrator/HR-provisioned profiles are eligible for legacy automatic promotion.
// Self-entered titles are not authorization to grant managerial access.
const syncReportingRoles = async (req,res) => {
  const {tenantId,_id:actorId} = req.user;
  const administrators = await User.distinct('_id',{tenantId,role:'Admin'});
  const auditRows = await AuditLog.find({tenantId,userId:{$in:administrators},action:{$in:['provisioned employee','updated employee','created employee']}}).select('details.employeeId').lean();
  const approved = [...new Set(auditRows.map(row=>String(row.details?.employeeId || '')).filter(id=>mongoose.isValidObjectId(id)))];
  const profiles = await Employee.find({tenantId,_id:{$in:approved},userId:{$ne:null}}).select('userId designation').lean();
  let updated = 0;
  for (const profile of profiles) {
    if (!managerialTitle(profile.designation)) continue;
    const result = await User.updateOne({_id:profile.userId,tenantId,role:'Employee',disabled:{$ne:true}},{$set:{role:'Manager',duty:''},$addToSet:{modules:{$each:roleModules.Manager}},$inc:{sessionVersion:1}});
    updated += result.modifiedCount;
  }
  if (updated) await AuditLog.create({tenantId,userId:actorId,action:'synchronized designation roles',details:{updated}});
  res.json({updated});
};
const reportingManagers = async (req,res) => res.json(await eligibleManagers(req.user.tenantId));
module.exports = {
  reportingManagers,
  syncReportingRoles,
  completeOwnProfile,
  validateEmployee,
  createEmployee,
  getEmployees,
  getEmployeeById,
  updateEmployee,
  deleteEmployee,
  getEmployeeAnalytics,
  getEmployeeMe,
};
