const router = require('express').Router();
const mongoose = require('mongoose');
const Employee = require('../models/Employee');
const User = require('../models/User');
const Attendance = require('../models/Attendance');
const Holiday = require('../models/Holiday');
const Leave = require('../models/Leave');
const { lockSchedule, requireOpenPeriod } = require('../utils/attendancePolicy');
const Request = require('../models/WorkRequest');
const Bulletin = require('../models/Bulletin');
const Audit = require('../models/AuditLog');
const { pendingServiceActions } = require('../utils/serviceDesk');
const { authMiddleware, roleMiddleware } = require('../middlewares/auth');
const { managerScope, roleModules, assignments, dayStart, fail } = require('../utils/workforce');
const { getEmployeeShift, computeStatusFromShift } = require('../controllers/attendanceController');

router.use(authMiddleware);
const staff = roleMiddleware(['HR', 'Admin']);

router.get('/profiles', staff, (_req, res) => res.json(Object.entries(assignments).map(([name, item]) => ({ name, role:item.role }))));

router.get('/optional-holidays', async (req, res) => {
  const { tenantId, employeeId } = req.user;
  const employee = await Employee.findOne({ _id: employeeId, tenantId });
  if (!employee) return res.json([]);
  res.json(await Holiday.find({ tenantId, isOptional: true, date: { $gte: dayStart() },
    location: { $in: ['', null, employee.location] } }).select('name date location').sort({ date: 1 }));
});

router.get('/overview', async (req, res) => {
  const { tenantId, employeeId, role } = req.user;
  const scope = await managerScope(req.user);
  const reviewer = role !== 'Employee';
  const pending = { tenantId, status: 'Pending', $and: [scope, { employeeId: { $ne: employeeId } }] };
  const now = new Date();
  const monday = dayStart(now);
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
  const Sheet = require('../models/Timesheet');
  const [updates, requests, sheets, leaves, mine, serviceActions] = await Promise.all([
    Bulletin.find({ tenantId, audience: { $in: ['Everyone', role, req.user.duty].filter(Boolean) }, publishAt: { $lte: now },
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] }).sort({ publishAt: -1 }).limit(4).lean(),
    reviewer ? Request.countDocuments(pending) : 0,
    reviewer ? Sheet.countDocuments(pending) : 0,
    reviewer ? Leave.countDocuments({ ...pending, status: role === 'Manager' ? 'HR_Approved' :
      role === 'HR' ? 'Pending' : { $in: ['Pending','HR_Approved'] } }) : 0,
    employeeId ? Sheet.findOne({ tenantId, employeeId, weekStart: monday }).select('status') : null,
    pendingServiceActions(req.user),
  ]);
  res.json({ updates, requests, sheets, leaves, serviceActions, weekStatus: mine?.status || 'Not started' });
});

router.get('/requests', async (req, res) => {
  const { tenantId, role, employeeId } = req.user;
  const scope = role === 'Employee' ? { employeeId } : await managerScope(req.user, true);
  res.json(await Request.find({ tenantId, ...scope }).populate('employeeId', 'name')
    .populate('reviewedBy', 'name').sort({ createdAt: -1 }));
});

router.post('/requests', async (req, res) => {
  const { tenantId, employeeId } = req.user;
  const { kind, reason, holidayId } = req.body;
  const moduleName = kind === 'Optional holiday' ? 'LeaveManagement' : 'Attendance';
  if (!req.user.modules.includes(moduleName)) fail(403, 'Your account does not have access to this module');
  if (!employeeId) fail(403, 'A linked employee profile is required');
  if (!['Regularisation', 'Optional holiday'].includes(kind) || typeof reason !== 'string' || !reason.trim()) {
    fail(400, 'Choose a request type and enter a reason');
  }
  const data = { tenantId, employeeId, kind, reason: reason.trim() };
  if (kind === 'Regularisation') {
    const clockIn = new Date(req.body.clockIn);
    const clockOut = new Date(req.body.clockOut);
    if (!req.body.clockIn || !req.body.clockOut || !Number.isFinite(+clockIn) || !Number.isFinite(+clockOut) ||
        clockOut <= clockIn || clockOut > new Date() || clockOut - clockIn > 86400000) {
      fail(400, 'Enter completed punches in chronological order, at most 24 hours apart');
    }
    Object.assign(data, { clockIn, clockOut, date: dayStart(clockIn) });
  }
  try {
    const row = await mongoose.connection.transaction(async session => {
      await lockSchedule(tenantId, employeeId, session);
      if (kind === 'Optional holiday') {
        const employee = await Employee.findOne({ _id:employeeId, tenantId }).select('location');
        const holiday = await Holiday.findOneAndUpdate({ _id:holidayId, tenantId, isOptional:true,
          date:{ $gte:dayStart() }, location:{ $in:['',null,employee.location] } }, { $inc:{ bookingRevision:1 } });
        if (!holiday) fail(400,'Choose an upcoming optional holiday for your location');
        data.date = dayStart(holiday.date);
        data.holidayId = holiday._id;
      }
      await requireOpenPeriod(tenantId, data.date, data.date, session);
      if (kind === 'Optional holiday' && await Leave.exists({ tenantId, employeeId, status: { $nin: ['Rejected','Withdrawn'] },
        startDate: { $lte: data.date }, endDate: { $gte: data.date } }).session(session)) fail(409, 'An active leave request already covers this holiday');
      const [created] = await Request.create([data], { session });
      return created;
    });
    res.status(201).json(row);
  } catch (error) {
    if (error.code === 11000) fail(409, 'An active request already exists for this day');
    throw error;
  }
});

router.post('/requests/:id/withdraw', async (req, res) => {
  const { tenantId, employeeId } = req.user;
  if (!employeeId) fail(403, 'A linked profile is required');
  const row = await Request.findOneAndUpdate({ _id:req.params.id, tenantId, employeeId, status:'Pending' },
    { $set:{ status:'Withdrawn', active:false } }, { new:true });
  if (!row) fail(409, 'Only your pending request can be withdrawn');
  res.json(row);
});

router.put('/requests/:id', roleMiddleware(['Admin', 'HR', 'Manager']), async (req, res) => {
  const { tenantId, employeeId, _id } = req.user;
  const { status, decisionNote = '' } = req.body;
  if (!['Approved', 'Rejected'].includes(status) || typeof decisionNote !== 'string' ||
      (status === 'Rejected' && !decisionNote.trim())) fail(400, 'A rejection requires a reason');
  const scope = await managerScope(req.user);
  const result = await mongoose.connection.transaction(async session => {
    const row = await Request.findOne({ _id: req.params.id, tenantId, ...scope }).session(session);
    if (!row) fail(404, 'Request not found');
    if (String(row.employeeId) === String(employeeId)) fail(403, 'Another reviewer must decide your request');
    if (row.status !== 'Pending') fail(409, 'This request already has a decision');
    if (status === 'Approved') {
      const { date } = row;
      await lockSchedule(tenantId, row.employeeId, session);
      await requireOpenPeriod(tenantId, date, date, session);
      const filter = { tenantId, employeeId: row.employeeId, date };
      const existing = await Attendance.findOne(filter).session(session);
      let fields;
      if (row.kind === 'Regularisation') {
        const shift = await getEmployeeShift(tenantId, row.employeeId, date);
        fields = { ...computeStatusFromShift(shift, row.clockIn, row.clockOut), clockIn: row.clockIn,
          clockOut: row.clockOut, hoursWorked: (row.clockOut - row.clockIn) / 3600000 };
      } else {
        const holiday = await Holiday.findOne({ _id: row.holidayId, tenantId, isOptional: true, date }).session(session);
        if (!holiday || existing?.clockIn) fail(409, 'The holiday or attendance record has changed');
        fields = { status: 'On-Leave', hoursWorked: 0, overtimeMins: 0, isLate: false };
      }
      await Attendance.updateOne(filter, { $set: { ...fields, method: 'admin', notes: row.kind } }, { upsert: true, session });
    }
    Object.assign(row, { status, active: status === 'Approved', decisionNote: decisionNote.trim(), reviewedBy: _id, reviewedAt: new Date() });
    await Audit.create([{ tenantId, userId:_id, action:status.toLowerCase() + ' ' + row.kind.toLowerCase(),
      details:{ requestId:row._id, employeeId:row.employeeId } }], { session });
    return row.save({ session });
  });
  res.json(result);
});

router.get('/bulletins', async (req, res) => {
  const { tenantId, role } = req.user;
  const now = new Date();
  const scope = ['Admin', 'HR'].includes(role) ? {} : {
    audience: { $in: [role, 'Everyone', req.user.duty].filter(Boolean) }, publishAt: { $lte: now },
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  };
  res.json(await Bulletin.find({ tenantId, ...scope }).sort({ publishAt: -1 }).populate('author', 'name'));
});

router.post('/bulletins', staff, async (req, res) => {
  const { title, body, kind, audience, publishAt, expiresAt } = req.body;
  const start = publishAt ? new Date(publishAt) : new Date();
  if (expiresAt && new Date(expiresAt) <= start) fail(400, 'Expiry must follow publication');
  res.status(201).json(await Bulletin.create({ tenantId: req.user.tenantId, author: req.user._id,
    title, body, kind, audience, publishAt: start, expiresAt: expiresAt || null }));
});

router.delete('/bulletins/:id', staff, async (req, res) => {
  const row = await Bulletin.findOneAndDelete({ tenantId: req.user.tenantId, _id: req.params.id });
  if (!row) fail(404, 'Notice not found');
  res.sendStatus(204);
});

router.post('/directory/:id/reset-password', roleMiddleware(['Admin']), async (req, res) => {
  const employee = await Employee.findOne({ _id: req.params.id, tenantId: req.user.tenantId });
  const account = employee && await User.findOne({ _id: employee.userId, tenantId: req.user.tenantId });
  if (!account || account.role === 'Admin' || account.disabled) fail(409, 'Select an active employee, manager or HR account');
  const setup = require('../utils/platform').temporaryAccess();
  Object.assign(account, setup);
  account.sessionVersion = (account.sessionVersion || 0) + 1;
  await account.save();
  res.set('Cache-Control', 'no-store').json({ temporaryPassword:setup.password });
});

router.get('/directory', staff, async (req, res) => {
  res.json(await Employee.find({ tenantId: req.user.tenantId }).select('name email designation managerUserId userId')
    .populate('userId', 'role duty disabled name').sort({ name: 1 }));
});

router.put('/directory/:id', staff, async (req, res) => {
  const { tenantId } = req.user;
  await mongoose.connection.transaction(async session => {
    const employee = await Employee.findOne({ _id: req.params.id, tenantId }).session(session);
    if (!employee) fail(404, 'Employee not found');
    const account = await User.findOne({ _id: employee.userId, tenantId }).session(session);
    if (!account) fail(409, 'Employee has no login account');
    const { role, managerUserId, disabled, duty = account.duty || '' } = req.body;
    if (duty && (!Object.hasOwn(assignments, duty) || assignments[duty].role !== role)) fail(400, 'Choose a valid access profile');
    if (!['Manager', 'HR', 'Employee'].includes(role) || typeof disabled !== 'boolean') fail(400, 'Invalid access settings');
    if (account.role === 'Admin' || account._id.equals(req.user._id)) fail(403, 'This account is protected');
    if (req.user.role !== 'Admin' && (account.role !== 'Employee' || role !== 'Employee' || duty !== (account.duty || '') || disabled !== !!account.disabled)) {
      fail(403, 'Only an administrator can change access');
    }
    if (managerUserId && (account._id.equals(managerUserId) ||
      !await User.exists({ _id: managerUserId, tenantId, role: 'Manager', disabled: { $ne: true } }).session(session))) {
      fail(400, 'Choose an active reporting manager');
    }
    if (account.role === 'Manager' && (disabled || role !== 'Manager') &&
        await Employee.exists({ tenantId, managerUserId: account._id }).session(session)) fail(409, 'Reassign direct reports first');
    let supervisor = managerUserId;
    const visited = new Set([String(account._id)]);
    while (supervisor) {
      if (visited.has(String(supervisor))) fail(400, 'Reporting lines cannot form a cycle');
      visited.add(String(supervisor));
      supervisor = (await Employee.findOne({ tenantId, userId: supervisor }).select('managerUserId').session(session))?.managerUserId;
    }
    if (role !== account.role || duty !== (account.duty || '')) {
      account.modules = [...new Set([...roleModules[role], ...(assignments[duty]?.modules || [])])];
      account.duty = duty;
      account.role = role;
    }
    if (account.disabled !== disabled) account.disabled = disabled;
    if (account.isModified('role') || account.isModified('duty') || account.isModified('disabled')) account.sessionVersion = (account.sessionVersion || 0) + 1;
    employee.managerUserId = managerUserId || null;
    await account.save({ session });
    await employee.save({ session });
    await Audit.create([{ tenantId, userId: req.user._id, action: 'updated access', details: { employeeId: employee._id, role, duty, managerUserId, disabled } }], { session });
  });
  res.sendStatus(204);
});
module.exports = router;
