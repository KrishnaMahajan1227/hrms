const mongoose = require('mongoose');
const { query } = require('express-validator');
const { managerScope, fail } = require('../utils/workforce');
const Timesheet = require('../models/Timesheet');
const Employee = require('../models/Employee');
const AuditLog = require('../models/AuditLog');
const Task = require('../models/ProjectTask');
const Leave = require('../models/Leave');
const Holiday = require('../models/Holiday');
const { companyWeeklyOffs } = require('../utils/weeklyOff');
const Unlock = require('../models/TimesheetUnlock');
const Notification = require('../models/Notification');
const { loggedHours, statusOf } = require('../utils/progress');
const { same, weekOf, isBreakRow } = require('../utils/projectRules');
const { breakName, clock } = require('../utils/breaks');
const Attendance = require('../models/Attendance');
const { dayStart } = require('../utils/workforce');
const { today, span, changeDay } = require('../utils/timesheetDay');
const { approvalScope, approverUsers } = require('../utils/approvers');

const toMonday = (d) => {
  const x = new Date(d);
  if (isNaN(x)) return null;
  // treat Monday as 0 .. Sunday as 6
  const dow = (x.getDay() + 6) % 7; // JS: 0=Sun -> shift to Mon=0
  x.setDate(x.getDate() - dow);
  x.setHours(0,0,0,0);
  return x;
};


const clean = (v, max = 2000) => String(v || '').trim().slice(0, max);
const linked = u => { if (!u.employeeId) fail(400, 'Employee not linked'); };

// ---------- Save one day (own timesheet only) ----------
const saveDay = async (req, res) => {
  const u = req.user, { date, entries, revision } = req.body;
  linked(u);
  if (!Array.isArray(entries) || entries.filter(e => !e.auto).length > 30) fail(400, 'Enter up to 30 entries for a day');
  weekOf(date);
  const ids = [...new Set(entries.map(e => e.taskId).filter(Boolean))];
  if (ids.some(id => !mongoose.isValidObjectId(id))) fail(400, 'Invalid task');
  try {
    const sheet = await mongoose.connection.transaction(async session => {
      // Validate assignments in the same snapshot as the day being saved.
      const tasks = await Task.find({ _id: { $in: ids }, tenantId: u.tenantId, assigneeId: u.employeeId, archived: false })
        .select('title projectId').session(session)
        .populate({ path: 'projectId', select: 'name archived', match: { tenantId: u.tenantId } }).lean();
      const saved = await changeDay(u, date, session, (all, day, current) => {
        if (revision !== undefined && revision !== (current?.updatedAt?.toISOString() || '')) fail(409, 'This timesheet changed elsewhere. Reload and try again.');
        const before = all.filter(e => e.day === day);
        // Punch breaks are kept as stored; what the browser sends back for them is ignored.
        const rows = entries.filter(row => !row.auto).map(row => {
          const old = before.find(o => !o.auto && (row.taskId ? same(o.taskId, row.taskId) : !o.taskId && o.task === clean(row.task)) && (o.start || '') === (row.start || ''));
          // Rows saved before start and end times existed may stay as they are.
          const untimed = !row.start && !row.end && old && !old.start && +old.hours === +row.hours;
          const time = untimed ? { hours: old.hours } : { start: row.start, end: row.end, hours: span(row.start, row.end).hours };
          let work = { project: clean(row.project, 140), task: clean(row.task, 160) };
          if (isBreakRow(row)) {
            return { day, isBreak: true, project: 'Break', task: clean(row.task, 160) || 'Short break', ...time, notes: clean(row.notes) };
          }
          if (row.taskId) {
            const task = tasks.find(t => same(t._id, row.taskId));
            if (task?.projectId && !task.projectId.archived) work = { taskId: task._id, projectId: task.projectId._id, project: task.projectId.name, task: task.title };
            // A former assignee may resave their existing row alongside other work,
            // but cannot extend it or add hours against the transferred task.
            else if (old && (old.end || '') === (row.end || ''))
              work = { taskId: old.taskId, projectId: old.projectId, project: old.project, task: old.task };
            else fail(403, 'Choose a task assigned to you');
          } else if (!work.task) fail(400, 'Write what you worked on');
          // changeDay removes the billing mark if the counted hours end up different.
          return { day, ...work, ...time, notes: clean(row.notes), billedHours: old?.billedHours };
        });
        return [...all.filter(e => e.day !== day || e.auto), ...rows];
      });
      await AuditLog.create([{ tenantId: u.tenantId, userId: u._id, action: 'saved timesheet day', details: { timesheetId: saved._id, date } }], { session });
      return saved;
    });
    res.json(sheet);
  } catch (e) {
    if (e.code === 11000) fail(409, 'This timesheet changed elsewhere. Reload and try again.');
    throw e;
  }
};

// Working days in the last week with no time, so they can be regularised.
async function missedDays(u) {
  const { tenantId, employeeId } = u;
  const days = Array.from({ length: 7 }, (_, i) => new Date(Date.parse(today()) - (i + 1) * 86400000).toISOString().slice(0, 10));
  const local = v => new Date(v).toLocaleDateString('en-CA', { timeZone: process.env.APP_TIMEZONE || 'Asia/Kolkata' });
  const from = new Date(Date.parse(days[6]) - 86400000), to = new Date(Date.parse(today()));
  const [employee, offs, holidays, leaves, sheets] = await Promise.all([
    Employee.findOne({ _id: employeeId, tenantId }).lean(),
    companyWeeklyOffs(tenantId),
    Holiday.find({ tenantId, isOptional: { $ne: true }, date: { $gte: from, $lte: to } }).lean(),
    Leave.find({ tenantId, employeeId, status: 'Manager_Approved', leaveType: { $nin: ['wfh', 'on-duty'] }, isHalfDay: { $ne: true }, endDate: { $gte: from }, startDate: { $lte: to } }).lean(),
    Timesheet.find({ tenantId, employeeId, weekStart: { $in: [...new Set(days.map(d => +weekOf(d).weekStart))].map(t => new Date(t)) } }).lean(),
  ]);
  const joined = employee?._id.getTimestamp(); // no reminders for days before the profile existed
  // Reminders begin from the day the company started using timesheets.
  const since = process.env.TIMESHEET_REMINDERS_FROM || '2026-12-24';
  return days.filter(d => {
    const { weekStart, day } = weekOf(d);
    if (d < since) return false;
    if (joined && d < local(joined)) return false;
    if (offs.includes(new Date(d + 'T12:00:00Z').getUTCDay())) return false;
    if (holidays.some(h => local(h.date) === d && (!h.location || h.location === employee?.location))) return false;
    if (leaves.some(l => d >= local(l.startDate) && d <= local(l.endDate))) return false;
    return !sheets.some(s => +s.weekStart === +weekStart && s.entries.some(e => e.day === day && e.hours > 0 && !isBreakRow(e)));
  }).reverse();
}

// Missed days that are not already open or waiting for the manager.
async function pendingDays(u) {
  const [missed, requests] = await Promise.all([
    missedDays(u),
    Unlock.find({ tenantId: u.tenantId, employeeId: u.employeeId, $or: [{ status: 'Pending' }, { status: 'Approved', openUntil: { $gt: new Date() } }] }).select('dates').lean(),
  ]);
  const handled = new Set(requests.flatMap(r => r.dates));
  return missed.filter(d => !handled.has(d));
}

// Punch times of one day, shown beside the timesheet.
async function punchOf(u, date) {
  if (!u.employeeId || !/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !Number.isFinite(+dayStart(date))) return null;
  const att = await Attendance.findOne({ tenantId: u.tenantId, employeeId: u.employeeId, date: dayStart(date) }).lean();
  if (!att?.clockIn) return null;
  const running = !att.clockOut && att.breaks?.find(b => !b.end);
  return { clockIn: clock(att.clockIn), clockOut: att.clockOut ? clock(att.clockOut) : null,
    onBreak: running ? { name: breakName(running.kind), start: clock(running.start) } : null };
}

// ---------- Change requests for locked days ----------
const openDays = async (req, res) => {
  const u = req.user;
  const requests = u.employeeId ? await Unlock.find({ tenantId: u.tenantId, employeeId: u.employeeId }).sort({ createdAt: -1 }).limit(20).lean() : [];
  const unlocked = requests.filter(r => r.status === 'Approved' && r.openUntil > new Date()).flatMap(r => r.dates);
  res.json({ today: today(), unlocked, requests, missed: u.employeeId ? await missedDays(u) : [], punch: await punchOf(u, req.query.date) });
};

const requestChange = async (req, res) => {
  const u = req.user;
  linked(u);
  const dates = [...new Set(Array.isArray(req.body.dates) ? req.body.dates : [])].sort();
  const reason = clean(req.body.reason, 1000);
  if (!dates.length || dates.length > 31) fail(400, 'Choose between 1 and 31 days');
  dates.forEach(d => { weekOf(d); if (d >= today()) fail(400, 'Choose past days only. Today is already open.'); });
  if (!reason) fail(400, 'Write why you need the change');
  if (await Unlock.exists({ tenantId: u.tenantId, employeeId: u.employeeId, status: 'Pending', dates: { $in: dates } })) fail(409, 'A request for one of these days is already waiting');
  const employee = await Employee.findOne({ _id: u.employeeId, tenantId: u.tenantId });
  const row = await Unlock.create({ tenantId: u.tenantId, employeeId: u.employeeId, dates, reason });
  const reviewers = await approverUsers(u.tenantId, employee);
  if (reviewers.length) await Notification.insertMany(reviewers.map(r => ({ tenantId: u.tenantId, userId: r._id, type: 'TimesheetRequest',
    message: employee.name + ' asked to change the timesheet for ' + dates.length + ' day(s)', relatedId: row._id })));
  res.status(201).json(row);
};

const listRequests = async (req, res) => {
  const rows = await Unlock.find({ tenantId: req.user.tenantId, status: 'Pending', $and: await approvalScope(req.user) })
    .populate('employeeId', 'name').sort({ createdAt: 1 }).lean();
  res.json(rows);
};

const decideRequest = async (req, res) => {
  const u = req.user, { status } = req.body, decisionNote = clean(req.body.decisionNote, 1000);
  if (!['Approved', 'Rejected'].includes(status) || !mongoose.isValidObjectId(req.params.id)) fail(400, 'Invalid decision');
  if (status === 'Rejected' && !decisionNote) fail(400, 'Enter a rejection reason');
  const row = await Unlock.findOneAndUpdate({ _id: req.params.id, tenantId: u.tenantId, status: 'Pending', $and: await approvalScope(u) },
    { $set: { status, decisionNote, decidedBy: u._id, openUntil: status === 'Approved' ? new Date(Date.now() + 86400000) : null } }, { new: true });
  if (!row) fail(409, 'No pending request available to review');
  await AuditLog.create({ tenantId: u.tenantId, userId: u._id, action: 'decided timesheet request', details: { requestId: row._id, status } });
  const employee = await Employee.findOne({ _id: row.employeeId, tenantId: u.tenantId }).select('userId');
  if (employee?.userId) await Notification.create({ tenantId: u.tenantId, userId: employee.userId, type: 'TimesheetRequest',
    message: status === 'Approved' ? 'Your timesheet change request was approved. The days are open for 24 hours.' : 'Your timesheet change request was rejected: ' + decisionNote, relatedId: row._id });
  res.json(row);
};

// ---------- Open tasks of the people a reviewer can see ----------
const assignedTasks = async (req, res) => {
  const u = req.user;
  const tasks = await Task.find({ $and: [{ tenantId: u.tenantId, archived: false, status: { $ne: 'Completed' } },
    u.role === 'Manager' ? { assigneeId: (await managerScope(u, true)).employeeId } : {}] })
    .select('title status projectId assigneeId')
    .populate({ path: 'projectId', select: 'name archived', match: { tenantId: u.tenantId } })
    .populate({ path: 'assigneeId', select: 'name', match: { tenantId: u.tenantId } }).sort({ createdAt: 1 }).lean();
  const work = await loggedHours(u.tenantId, tasks.map(t => t._id));
  res.json(tasks.filter(t => t.assigneeId && t.projectId && !t.projectId.archived)
    .map(t => ({ _id: t._id, title: t.title, status: statusOf(t, work.get(String(t._id))?.hours), project: t.projectId.name, employeeId: t.assigneeId._id, name: t.assigneeId.name })));
};

// ---------- List Validator ----------
const validateList = [
  query('employeeId').optional().isMongoId(),
  query('weekStart').optional().isISO8601(),
];

// ---------- List ----------
const listTimesheets = async (req, res) => {
  const { tenantId, role, employeeId: userEmployeeId } = req.user;
  const { employeeId, weekStart } = req.query;

  try {
    const query = { tenantId };
    if (role === 'Employee') {
      query.employeeId = userEmployeeId;
    } else if (employeeId) {
      query.employeeId = employeeId;
    }
    if (weekStart) {
      const ws = toMonday(weekStart);
      if (!ws) return res.status(400).json({ message: 'Invalid weekStart' });
      query.weekStart = ws;
    }

    const rows = await Timesheet.find({ $and: [query, await managerScope(req.user, true)] })
      .populate('employeeId', 'name')
      .populate('approverId', 'name email')
      .sort({ weekStart: -1, 'employeeId.name': 1 });

    res.json(rows);
  } catch (err) {
    console.error('listTimesheets error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// ---------- Analytics ----------
const listAnalytics = async (req, res) => {
  const { tenantId } = req.user;
  const { from, to } = req.query; // optional ISO dates (weekStart range)
  try {
    const match = { tenantId, ...await managerScope(req.user) };
    if (from) {
      const f = toMonday(from);
      if (!f) return res.status(400).json({ message: 'Invalid from' });
      match.weekStart = { ...(match.weekStart || {}), $gte: f };
    }
    if (to) {
      const t = toMonday(to);
      if (!t) return res.status(400).json({ message: 'Invalid to' });
      match.weekStart = { ...(match.weekStart || {}), $lte: t };
    }

    const rows = await Timesheet.aggregate([
      { $match: match },
      {
        $group: {
          _id: { employeeId: '$employeeId', weekStart: '$weekStart' },
          hours: { $sum: '$totalHours' },
        }
      },
      { $sort: { '_id.weekStart': -1 } }
    ]);

    res.json(rows);
  } catch (err) {
    console.error('listAnalytics error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = { validateList, listTimesheets, listAnalytics, saveDay, openDays, requestChange, listRequests, decideRequest, pendingDays, assignedTasks };
