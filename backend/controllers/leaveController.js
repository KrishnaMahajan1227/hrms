const WorkRequest = require('../models/WorkRequest');
const Attendance = require('../models/Attendance');
const { lockSchedule, requireOpenPeriod, fullAbsence } = require('../utils/attendancePolicy');
const mongoose = require('mongoose');
const { managerScope, fail, dayStart } = require('../utils/workforce');
const { approvalScope, approverUsers } = require('../utils/approvers');
const { companyWeeklyOffs } = require('../utils/weeklyOff');
const Leave = require('../models/Leave');
const LeavePolicy = require('../models/LeavePolicy');
const { policyFor, promised } = require('../utils/leaveYear');
const Employee = require('../models/Employee');
const Notification = require('../models/Notification');
const AuditLog = require('../models/AuditLog');
const User = require('../models/User');
const Holiday = require('../models/Holiday');
const { body, validationResult } = require('express-validator');

/* -------------------- VALIDATION -------------------- */
const validateLeave = [
  body('employeeId').isMongoId().withMessage('Valid employee ID is required'),
  body('startDate').isDate().withMessage('Valid start date is required'),
  body('endDate').isDate().withMessage('Valid end date is required'),
  body('reason').isString().notEmpty().withMessage('Reason is required'),
  body('leaveType').isIn(['casual', 'sick', 'maternity', 'wfh', 'on-duty']).withMessage('Valid leave type is required'),
];

const validateLeaveStatus = [
  body('status')
    .isIn(['Manager_Approved', 'Rejected'])
    .withMessage('Invalid status'),
];

/* -------------------- HELPERS -------------------- */
// Parse a "YYYY-MM-DD" (or Date) into local midnight Date (avoids UTC shift)
const parseLocalYMD = (val) => {
  if (val instanceof Date) {
    const d = new Date(val.getFullYear(), val.getMonth(), val.getDate());
    d.setHours(0, 0, 0, 0);
    return d;
  }
  if (typeof val === 'string') {
    const [y, m, d] = val.split('-').map(Number);
    if (y && m && d) return new Date(y, m - 1, d, 0, 0, 0, 0);
  }
  const x = new Date(val);
  return new Date(x.getFullYear(), x.getMonth(), x.getDate(), 0, 0, 0, 0);
};

const normalizeDate = (d) => parseLocalYMD(d);

const getHolidaySet = async (tenantId, startDate, endDate, location = '') => {
  const q = { tenantId, isOptional: { $ne: true }, date: { $gte: normalizeDate(startDate), $lte: normalizeDate(endDate) } };
  const rows = await Holiday.find(q).lean();
  const set = new Set();
  for (const h of rows) {
    if (h && h.date) {
      const d = new Date(h.date);
      d.setHours(0, 0, 0, 0);
      if (!h.location || !location || h.location === location) {
        set.add(d.getTime());
      }
    }
  }
  return set;
};

const calculateLeaveDays = async ({ tenantId, startDate, endDate, employeeLocation = '' }) => {
  let current = parseLocalYMD(startDate);
  const end = parseLocalYMD(endDate);

  const holidaySet = await getHolidaySet(tenantId, current, end, employeeLocation);

  const weeklyOffs = await companyWeeklyOffs(tenantId);
  let days = 0;
  while (current <= end) {
    const key = +current;
    const isWeekend = weeklyOffs.includes(current.getDay());
    const isHoliday = holidaySet.has(key);
    if (!isWeekend && !isHoliday) days += 1;

    current = new Date(current.getFullYear(), current.getMonth(), current.getDate() + 1);
  }
  return days;
};

const createLeave = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
  const { tenantId, _id: userId, role } = req.user;
  const { employeeId, reason, leaveType, halfDaySession } = req.body;
  const startDate = parseLocalYMD(req.body.startDate);
  const endDate = parseLocalYMD(req.body.endDate);
  if (startDate > endDate) fail(400, 'End date must follow the start date');
  if (['Employee','Manager'].includes(role) && String(req.user.employeeId) !== employeeId) fail(403, 'Submit only your own leave');
  if (leaveType === 'maternity') fail(403, 'Maternity leave is recorded by your manager or HR. Please talk to them.');
  const half = req.body.isHalfDay === true;
  if (half && (+startDate !== +endDate || !['First Half','Second Half'].includes(halfDaySession))) fail(400, 'Select one day and a half-day session');
  const leave = await mongoose.connection.transaction(async session => {
    const employee = await lockSchedule(tenantId, employeeId, session);
    await requireOpenPeriod(tenantId, startDate, endDate, session);
    const overlapping = await Leave.exists({ tenantId, employeeId, status: { $nin: ['Rejected','Withdrawn'] },
      startDate: { $lte: endDate }, endDate: { $gte: startDate } }).session(session);
    const optional = await WorkRequest.exists({ tenantId, employeeId, kind: 'Optional holiday', active: true,
      date: { $gte: startDate, $lte: endDate } }).session(session);
    if (overlapping || optional) fail(409, 'An active request already covers these dates');
    let days = await calculateLeaveDays({ tenantId, startDate, endDate, employeeLocation: employee.location });
    if (!days) fail(400, 'Select at least one working day');
    if (half) days = 0.5;
    if (!['wfh','on-duty'].includes(leaveType)) {
      const year = startDate.getFullYear();
      // Next year's leave is checked against next year's allowance.
      const available = year > new Date().getFullYear()
        ? (await policyFor(tenantId, session))[leaveType] - await promised(tenantId, employeeId, leaveType, year, ['Pending','Manager_Approved'], session)
        : employee.leaveBalance?.[leaveType] ?? 0;
      if (available < days) fail(400, 'Insufficient leave balance');
    }
    const [row] = await Leave.create([{ tenantId, employeeId, startDate, endDate, reason, leaveType, status: 'Pending',
      balanceVersion: 2, chargedDays: days, isHalfDay: half, halfDaySession: half ? halfDaySession : undefined }], { session });
    const reviewers = (await approverUsers(tenantId, employee, session)).map(r => r._id);
    if (reviewers.length) await Notification.insertMany(reviewers.map(id => ({ tenantId, userId: id, type: 'LeaveRequest',
      message: employee.name + ' requested ' + days + ' day(s) of ' + leaveType, relatedId: row._id })), { session, ordered: true });
    await AuditLog.create([{ tenantId, userId, action: 'created leave request', details: { leaveId: row._id, employeeId } }], { session });
    return row;
  });
  res.status(201).json(leave);
};

/* -------------------- LIST -------------------- */
const getLeaves = async (req, res) => {
  const { tenantId, role, employeeId: userEmployeeId } = req.user;
  const q = { tenantId };
  if (role === 'Employee') q.employeeId = userEmployeeId;

  const rows = await Leave.find({ $and: [q, await managerScope(req.user, true)] })
    .populate('employeeId', 'name email department designation location')
    .sort({ createdAt: -1 });

  res.json(rows);
};

/* -------------------- UPDATE STATUS -------------------- */
const updateLeave = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { tenantId, _id: actorId } = req.user;
  const { id } = req.params;
  const { status } = req.body;

  const scope = await approvalScope(req.user);
  const result = await mongoose.connection.transaction(async session => {
    const leave = await Leave.findOne({ _id: id, tenantId, $and: scope }).session(session);
    if (!leave) fail(404, 'Leave not found');
    if (['Rejected', 'Withdrawn', 'Manager_Approved'].includes(leave.status)) fail(409, 'This leave already has a final decision');
    const employee = await lockSchedule(tenantId, leave.employeeId, session);
    if (status !== 'Rejected') await requireOpenPeriod(tenantId, leave.startDate, leave.endDate, session);
    if (status === 'Rejected') {
      leave.decisionNote = String(req.body.decisionNote || '').trim();
      if (!leave.decisionNote || leave.decisionNote.length > 1000) fail(400, 'Enter a rejection reason of up to 1000 characters');
    }
    const days = leave.chargedDays ?? await calculateLeaveDays({ tenantId, startDate: leave.startDate, endDate: leave.endDate, employeeLocation: employee.location });
    const coveredDays = { $gte:dayStart(leave.startDate), $lt:new Date(+dayStart(leave.endDate)+86400000) };
    if (status === 'Manager_Approved' && fullAbsence(leave) &&
        await Attendance.exists({tenantId,employeeId:employee._id,date:coveredDays,
          $or:[{clockIn:{$ne:null}},{status:{$in:['Present','Half-Day']}}]}).session(session))
      fail(409,'Attendance already exists for this leave. Resolve the conflict before approving.');
    const balance = 'leaveBalance.' + leave.leaveType;
    // Earlier releases charged at HR approval. Honour that charge for in-flight legacy requests.
    const previouslyCharged = leave.status === 'HR_Approved' && leave.balanceVersion !== 2;
    const year = leave.startDate.getFullYear();
    const later = year > new Date().getFullYear() && !previouslyCharged && !['wfh','on-duty'].includes(leave.leaveType);
    if (status === 'Manager_Approved' && later) {
      // Paid from next year's balance when that year starts.
      const free = (await policyFor(tenantId, session))[leave.leaveType] - await promised(tenantId, employee._id, leave.leaveType, year, ['Manager_Approved'], session);
      if (free < days) fail(409, 'Insufficient leave balance');
      leave.deferred = true;
      leave.chargedDays = days;
    }
    if (status === 'Manager_Approved' && !later && !previouslyCharged && !['wfh','on-duty'].includes(leave.leaveType)) {
      const debit = await Employee.updateOne({ tenantId, _id: employee._id, [balance]: { $gte: days } },
        { $inc: { [balance]: -days } }, { session });
      if (!debit.matchedCount) fail(409, 'Insufficient remaining leave balance');
    }
    if (status === 'Rejected' && previouslyCharged) await Employee.updateOne({ _id: employee._id }, { $inc: { [balance]: days } }, { session });
    if (status === 'Manager_Approved') {
      const attendanceStatus = ['wfh','on-duty'].includes(leave.leaveType) ? 'Present' : leave.isHalfDay ? 'Half-Day' : 'On-Leave';
      await Attendance.updateMany({ tenantId, employeeId: employee._id, status: 'Absent', clockIn: null,
        date: coveredDays }, { $set: { status: attendanceStatus, notes: 'Auto-marked from approved leave' } }, { session });
    }
    if (status === 'Manager_Approved') leave.managerApprover = actorId;
    leave.status = status;
    leave.balanceVersion = 2;
    await leave.save({ session });
    await AuditLog.create([{ tenantId, userId: actorId, action: 'updated leave status', details: { leaveId: id, status } }], { session });
    if (employee.userId) await Notification.create([{ tenantId, userId: employee.userId, type: 'LeaveStatus',
      message: 'Your leave request is ' + status.replaceAll('_', ' ').toLowerCase(), relatedId: leave._id }], { session });
    return leave;
  });
  res.json(result);
};

/* -------------------- MATERNITY (recorded by staff, approved at once) -------------------- */
const recordMaternity = async (req, res) => {
  const { tenantId, _id: userId } = req.user;
  const { employeeId, startDate: from, endDate: to, reason } = req.body;
  const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
  if (!mongoose.isObjectIdOrHexString(employeeId) || !isDate(from) || !isDate(to) || from > to ||
      typeof reason !== 'string' || !reason.trim() || reason.length > 500) fail(400, 'Choose the employee, both dates and a note');
  if (String(req.user.employeeId) === employeeId) fail(403, 'Another person must record your leave');
  const scope = await managerScope(req.user, true);
  if (!await Employee.exists({ tenantId, $and: [{ _id: employeeId }, scope.employeeId ? { _id: scope.employeeId } : {}] })) fail(404, 'Employee not found');
  const startDate = parseLocalYMD(from), endDate = parseLocalYMD(to);
  await mongoose.connection.transaction(async session => {
    const employee = await lockSchedule(tenantId, employeeId, session);
    await requireOpenPeriod(tenantId, startDate, endDate, session);
    if (await Leave.exists({ tenantId, employeeId, status: { $nin: ['Rejected','Withdrawn'] }, startDate: { $lte: endDate }, endDate: { $gte: startDate } }).session(session))
      fail(409, 'An active request already covers these dates');
    const covered = { $gte: startDate, $lt: new Date(+endDate + 86400000) };
    if (await Attendance.exists({ tenantId, employeeId, date: covered, $or: [{ clockIn: { $ne: null } }, { status: { $in: ['Present','Half-Day'] } }] }).session(session))
      fail(409, 'Attendance already exists for these dates');
    const days = await calculateLeaveDays({ tenantId, startDate, endDate, employeeLocation: employee.location });
    if (!days) fail(400, 'Select at least one working day');
    const year = startDate.getFullYear(), later = year > new Date().getFullYear();
    const free = later ? (await policyFor(tenantId, session)).maternity - await promised(tenantId, employeeId, 'maternity', year, ['Manager_Approved'], session)
      : employee.leaveBalance?.maternity ?? 0;
    if (free < days) fail(400, 'Maternity balance is only ' + free + ' days. Ask the Admin to change it.');
    if (!later) await Employee.updateOne({ tenantId, _id: employeeId }, { $inc: { 'leaveBalance.maternity': -days } }, { session });
    const [row] = await Leave.create([{ tenantId, employeeId, startDate, endDate, reason: reason.trim(), leaveType: 'maternity',
      status: 'Manager_Approved', managerApprover: userId, balanceVersion: 2, chargedDays: days, deferred: later }], { session });
    await Attendance.updateMany({ tenantId, employeeId, status: 'Absent', clockIn: null, date: covered },
      { $set: { status: 'On-Leave', notes: 'Auto-marked from approved leave' } }, { session });
    await AuditLog.create([{ tenantId, userId, action: 'recorded maternity leave', details: { leaveId: row._id, employeeId } }], { session });
  });
  res.sendStatus(201);
};

/* -------------------- LEAVE SETTINGS (Admin) -------------------- */
const getPolicy = async (req, res) => {
  const { casual, sick, maternity, carryCasual, carrySick } = await policyFor(req.user.tenantId);
  res.json({ casual, sick, maternity, carryCasual, carrySick });
};
const savePolicy = async (req, res) => {
  const { tenantId, _id: userId } = req.user;
  const next = {};
  for (const key of ['casual','sick','maternity','carryCasual','carrySick']) {
    const value = req.body[key];
    if (typeof value !== 'number' || value < 0 || value > 366 || !Number.isInteger(value * 2)) fail(400, 'Enter days between 0 and 366 (half days allowed)');
    next[key] = value;
  }
  await mongoose.connection.transaction(async session => {
    const before = await policyFor(tenantId, session);
    await LeavePolicy.updateOne({ tenantId }, { $set: next }, { upsert: true, session });
    // Optional: move this year's balances by the difference, so used and adjusted days stay correct.
    if (req.body.applyNow === true) {
      const set = {};
      for (const type of ['casual','sick','maternity'])
        set['leaveBalance.' + type] = { $max: [0, { $add: [{ $ifNull: ['$leaveBalance.' + type, 0] }, next[type] - before[type]] }] };
      await Employee.updateMany({ tenantId }, [{ $set: set }], { session });
    }
    await AuditLog.create([{ tenantId, userId, action: 'updated leave settings', details: { ...next, applyNow: req.body.applyNow === true } }], { session });
  });
  res.sendStatus(204);
};

/* -------------------- ANALYTICS -------------------- */
const getLeaveAnalytics = async (req, res) => {
  const { tenantId } = req.user;
  const agg = await Leave.aggregate([
    { $match: { tenantId } },
    { $group: { _id: '$leaveType', count: { $sum: 1 } } },
  ]);
  res.json(agg);
};

/* -------------------- BALANCES -------------------- */
const adjustBalance = async (req, res) => {
  const { leaveType, remaining, previous, reason } = req.body;
  if (!['casual','sick','maternity'].includes(leaveType) || !Number.isSafeInteger(remaining * 2) ||
      typeof remaining !== 'number' || remaining < 0 || typeof previous !== 'number' || typeof reason !== 'string' ||
      !reason.trim() || reason.length > 500) fail(400, 'Enter a remaining balance in half days and a reason');
  const { tenantId, _id: userId } = req.user;
  const employeeId = req.params.id;
  if (String(req.user.employeeId) === employeeId) fail(403, 'Another administrator must adjust your balance');
  await mongoose.connection.transaction(async session => {
    const field = 'leaveBalance.' + leaveType;
    const result = await Employee.updateOne({ tenantId, _id: employeeId, [field]: previous }, { $set: { [field]: remaining } }, { session });
    if (!result.matchedCount) fail(409, 'This balance changed. Refresh the balances before adjusting it.');
    await AuditLog.create([{ tenantId, userId, action: 'adjusted leave balance', details: {
      employeeId, leaveType, previous, remaining, reason: reason.trim(),
    } }], { session });
  });
  res.sendStatus(204);
};

const getLeaveBalance = async (req, res) => {
  const { tenantId, role, employeeId: userEmployeeId } = req.user;
  const q = { tenantId };
  let employees;

  if (['Employee','Manager'].includes(role)) {
    employees = await Employee.find({ _id: userEmployeeId, tenantId }, 'name leaveBalance');
  } else {
    employees = await Employee.find(q, 'name leaveBalance');
  }

  res.json(formatBalances(employees, ['Admin','HR'].includes(role)).map(b => String(b.employeeId) === String(userEmployeeId) ? { ...b, maternity: undefined } : b));
};

function formatBalances(employees, withMaternity) {
  return employees.map((e) => ({
    employeeId: e._id,
    name: e.name,
    casual: e.leaveBalance?.casual ?? 0,
    sick: e.leaveBalance?.sick ?? 0,
    ...(withMaternity && { maternity: e.leaveBalance?.maternity ?? 0 }),
  }));

}

// Personal screens never need the company leave history or directory.
// A manager's team view keeps the established direct-report rule and own balance.
async function leaveWorkspace(req, res) {
  const {tenantId, _id:userId, employeeId, role, location} = req.user;
  const mine = role === 'Employee' || req.query.view === 'mine';
  const personalBalance = mine || role === 'Manager';
  const scope = mine ? {employeeId} : await managerScope(req.user, true);
  const [rows, people] = await Promise.all([
    Leave.find({tenantId, ...scope})
      .populate({path:'employeeId',match:{tenantId},select:'name department location'})
      .sort({createdAt:-1}).lean(),
    Employee.find(personalBalance ? {tenantId, _id:employeeId} : {tenantId})
      .select(personalBalance ? 'name leaveBalance' : 'name email leaveBalance'),
  ]);
  const balances = formatBalances(people, !personalBalance);
  // Staff who may have maternity leave recorded for them by this user.
  const team = mine ? [] : await Employee.find({tenantId, ...(scope.employeeId && {_id:scope.employeeId})}).select('name').sort({name:1}).lean();
  const maternityStaff = team.filter(e => String(e._id) !== String(employeeId));
  const employees = personalBalance ? [] : people.map(({_id,name,email})=>({_id,name,email}));
  const decidable = new Set((await Leave.find({tenantId, status:{$in:['Pending','HR_Approved']}, $and:await approvalScope(req.user)}).distinct('_id')).map(String));
  // Show who each request is waiting for, or who decided it.
  const staff = await Employee.find({tenantId, _id:{$in:rows.map(r=>r.employeeId?._id).filter(Boolean)}}).select('managerUserId userId').lean();
  const approvers = new Map(await Promise.all(staff.map(async e => [String(e._id), (await approverUsers(tenantId, e)).map(a=>a.name).join(', ')])));
  const deciders = new Map((await User.find({tenantId, _id:{$in:rows.map(r=>r.managerApprover).filter(Boolean)}}).select('name').lean()).map(x=>[String(x._id),x.name]));
  const leaves = rows.map(r => ({...r, canDecide:decidable.has(String(r._id)), approver:deciders.get(String(r.managerApprover)) || approvers.get(String(r.employeeId?._id)) || ''}));
  res.json({ leaves, balances, employees, maternityStaff, location:personalBalance ? location : '' });
}



/* -------------------- NOTIFICATIONS -------------------- */
const getNotifications = async (req, res) => {
  const { tenantId, _id: userId } = req.user;

  const q = { tenantId };
  const hasUserIdPath = Notification?.schema?.path('userId') ? true : false;
  if (hasUserIdPath) q.userId = userId;

  const rows = await Notification.find(q).sort({ createdAt: -1 }).limit(50);
  res.json(rows);
};

const markNotificationRead = async (req, res) => {
  const { tenantId, _id: userId } = req.user;
  const { id } = req.params;

  const q = { _id: id, tenantId };
  if (Notification?.schema?.path('userId')) q.userId = userId;

  const row = await Notification.findOneAndUpdate(q, { $set: { read: true } }, { new: true });
  if (!row) return res.status(404).json({ message: 'Notification not found' });
  res.json(row);
};

/* -------------------- MY APPROVED (for attendance calendar) -------------------- */
const listMyApproved = async (req, res) => {
  try {
    const { tenantId, employeeId } = req.user || {};
    if (!tenantId || !employeeId) return res.status(401).json({ message: 'Unauthorized' });

    const { from, to } = req.query || {};
    const fromDate = from ? parseLocalYMD(from) : new Date(1900, 0, 1);
    const toDate = to ? parseLocalYMD(to) : new Date(2999, 11, 31, 23, 59, 59, 999);

    const approvedStatuses = ['Manager_Approved'];

    const q = {
      tenantId,
      employeeId,
      status: { $in: approvedStatuses },
      startDate: { $lte: toDate },
      endDate: { $gte: fromDate },
    };

    const rows = await Leave.find(q)
      .select('startDate endDate leaveType status isHalfDay halfDaySession reason')
      .sort({ startDate: 1 })
      .lean();

    res.json(rows);
  } catch (e) {
    console.error('listMyApproved error', e.name);
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = {
  leaveWorkspace,
  adjustBalance,
  recordMaternity,
  getPolicy,
  savePolicy,
  validateLeave,
  validateLeaveStatus,
  createLeave,
  getLeaves,
  updateLeave,
  getLeaveAnalytics,
  getLeaveBalance,
  getNotifications,
  markNotificationRead,
  listMyApproved,
};
