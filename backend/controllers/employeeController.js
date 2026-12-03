const {checkPlacement}=require('../utils/employeePlacement');
const Employee = require('../models/Employee');
const AuditLog = require('../models/AuditLog');
const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const mongoose = require('mongoose');
const { provisionEmployee, selectedModules } = require('../utils/provisionEmployee');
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
];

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
    // populate email + modules for edit form prefill
    const employees = await Employee.find({ tenantId }).populate('userId', 'email modules');
    res.json(employees);
  } catch (error) {
    console.error('Error fetching employees:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

const getEmployeeById = async (req, res) => {
  const { tenantId } = req.user;
  const { id } = req.params;
  try {
    const employee = await Employee.findOne({ _id: id, tenantId }).populate('userId', 'email modules');
    if (!employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }
    res.json(employee);
  } catch (error) {
    console.error('Error fetching employee:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

const updateEmployee = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { tenantId, role, _id: actorId } = req.user;
  const { name, phone, designation, department, location, userId, modules } = req.body;
  const email = req.body.email.trim().toLowerCase();
  const record = await mongoose.connection.transaction(async session => {
    const employee = await Employee.findOne({ _id: req.params.id, tenantId }).session(session);
    if (!employee) fail(404, 'Employee not found');
    if (employee.userId && userId && !employee.userId.equals(userId)) fail(409, 'A login is already linked');
    if(employee.department!==department || employee.designation!==designation) await checkPlacement(tenantId,department,designation);
    const linkedId = employee.userId || userId;
    if (linkedId) {
      const user = await User.findOne({ _id: linkedId, tenantId }).session(session);
      if (!user || (!employee.userId && user.email !== email)) fail(400, 'Login account and profile email must match');
      if (role !== 'Admin' && ['HR','Admin'].includes(user.role)) fail(403, 'This account is protected');
      if (email !== user.email) user.sessionVersion = (user.sessionVersion || 0) + 1;
      Object.assign(user, { name, email });
      if (modules && user.role !== 'Admin') user.modules = selectedModules(modules);
      await user.save({ session });
      employee.userId = user._id;
    }
    Object.assign(employee, { name, email, phone, designation, department, location });
    await employee.save({ session });
    await AuditLog.create([{ tenantId, userId: actorId, action: 'updated employee', details: { employeeId: employee._id } }], { session });
    return employee.populate('userId', 'email modules');
  });
  res.json(record);
};

const deleteEmployee = async (req, res) => {
  const exists = await Employee.exists({ _id: req.params.id, tenantId: req.user.tenantId });
  res.status(exists ? 409 : 404).json({ message: exists ? 'Disable the login in Team access to preserve HR records' : 'Employee not found' });
};

const getEmployeeAnalytics = async (req, res) => {
  const { tenantId } = req.user;
  try {
    const totalEmployees = await Employee.countDocuments({ tenantId });
    res.json({ totalEmployees });
  } catch (error) {
    console.error('Error fetching analytics:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

const getEmployeeMe = async (req, res) => {
  const { tenantId, employeeId } = req.user;
  try {
    if (!employeeId) return res.status(404).json({ message: 'Employee profile not linked' });
    const employee = await Employee.findOne({ _id: employeeId, tenantId }).populate('userId', 'email modules');
    if (!employee) return res.status(404).json({ message: 'Employee not found' });
    res.json(employee);
  } catch (error) {
    console.error('Error fetching employee:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = {
  validateEmployee,
  createEmployee,
  getEmployees,
  getEmployeeById,
  updateEmployee,
  deleteEmployee,
  getEmployeeAnalytics,
  getEmployeeMe,
};
