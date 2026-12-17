const { managerScope, fail, dayStart } = require('../utils/workforce');
const Holiday = require('../models/Holiday');
const Attendance = require('../models/Attendance');
const Employee = require('../models/Employee');
const Shift = require('../models/Shift');
const ShiftAssignment = require('../models/ShiftAssignment');
const Leave = require('../models/Leave'); // for On-Leave integration
const User = require('../models/User');
const mongoose = require('mongoose');
const {breakDuration,netHours}=require('../utils/workTime');
const { requireOpenPeriod, lockSchedule } = require('../utils/attendancePolicy');

// ---------- utilities ----------
const normalizeDate = dayStart;

const parseHHMM = (s) => {
  if (!s || typeof s !== 'string') return null;
  const [hh, mm] = s.split(':').map(n => parseInt(n, 10));
  if (Number.isNaN(hh) || Number.isNaN(mm)) return null;
  return hh * 60 + mm;
};

// find active shift (assignment → else default)
const getEmployeeShift = async (tenantId, employeeId, onDate) => {
  const assign = await ShiftAssignment.findOne({
    tenantId,
    employeeId,
    effectiveFrom: { $lte: onDate },
    $or: [{ effectiveTo: null }, { effectiveTo: { $gte: onDate } }],
  }).populate('shiftId');

  if (assign?.shiftId) return assign.shiftId;
  return await Shift.findOne({ tenantId, isDefault: true });
};

const computeStatusFromShift = (shift, clockIn, clockOut, breakMinutes=0) => {
  if (!shift) return { status: 'Present', isLate: false, overtimeMins: 0 }; // no shift rules

  const startM = parseHHMM(shift.startTime);
  const endM = parseHHMM(shift.endTime);
  const grace = Number(shift.gracePeriodMins || 0);

  if (startM == null || endM == null) {
    return { status: 'Present', isLate: false, overtimeMins: 0 };
  }

  // compute mins from start of day
  const msMid = new Date(clockIn || clockOut || Date.now());
  msMid.setHours(0, 0, 0, 0);

  const minsFromMidnight = (dt) => Math.round((dt - msMid) / 60000);

  const inM = clockIn ? minsFromMidnight(clockIn) : null;
  const outM = clockOut ? minsFromMidnight(clockOut) : null;

  let isLate = false;
  if (inM != null && inM > startM + grace) isLate = true;

  let status = 'Present';
  let overtimeMins = 0;

  if (inM != null && outM != null) {
    const workedMins = Math.max(0, outM - inM - breakMinutes);
    const shiftMins = (endM - startM + 1440) % 1440;
    if (workedMins < Math.round(shiftMins * 0.5)) status = 'Half-Day';
    if (workedMins > shiftMins) overtimeMins = workedMins - shiftMins;
  }

  return { status, isLate, overtimeMins, earlyOut: outM != null && outM < (endM <= startM ? endM + 1440 : endM) };
};

const openPunch = (tenantId, employeeId, now, session = null) => Attendance.findOne({
  tenantId, employeeId, clockOut: null, clockIn: { $gte: new Date(+now - 86400000), $lte: now },
}).sort({ clockIn: -1 }).session(session);

const punchIn = async (req, res) => {
  const { tenantId, employeeId } = req.user;
  if (!employeeId) fail(403, 'A linked employee profile is required');
  const record = await mongoose.connection.transaction(async session => {
    await lockSchedule(tenantId, employeeId, session);
    const now = new Date();
    const date = dayStart(now);
    await requireOpenPeriod(tenantId, date, date, session);
    const att = await Attendance.findOne({ tenantId, employeeId, date }).session(session);
    if (att?.clockIn || await openPunch(tenantId, employeeId, now, session)) fail(409, 'You already have a punch-in');
    if (att?.status === 'On-Leave') fail(409, 'An approved absence covers today');
    const shift = await getEmployeeShift(tenantId, employeeId, date);
    const row = att || new Attendance({ tenantId, employeeId, date });
    Object.assign(row, computeStatusFromShift(shift, now, null), { clockIn: now, clockOut: null,
      method: req.body?.method || 'web', location: req.body?.location || '', notes: '', breaks:[], breakMinutes:0 });
    return row.save({ session });
  });
  res.json(record);
};

const punchOut = async (req, res) => {
  const { tenantId, employeeId } = req.user;
  if (!employeeId) fail(403, 'A linked employee profile is required');
  const record = await mongoose.connection.transaction(async session => {
    await lockSchedule(tenantId, employeeId, session);
    const now = new Date();
    const att = await openPunch(tenantId, employeeId, now, session);
    if (!att) fail(409, 'No open punch within the past 24 hours. Use attendance regularisation for a missed punch.');
    await requireOpenPeriod(tenantId, att.date, att.date, session);
    const shift = await getEmployeeShift(tenantId, employeeId, att.date);
    for(const b of att.breaks||[])if(!b.end)b.end=now;
    const minutes=breakDuration(att.breaks,att.clockIn,now);
    Object.assign(att, computeStatusFromShift(shift, att.clockIn, now,minutes), { clockOut: now,breakMinutes:minutes,
      location: att.location || req.body?.location || '', hoursWorked: netHours(att.clockIn,now,att.breaks) });
    return att.save({ session });
  });
  res.json(record);
};

const breakAction = async(req,res)=>{
 const {tenantId,employeeId}=req.user;if(!employeeId)fail(403,'A linked employee profile is required');
 const start=req.path.endsWith('break-start');
 const row=await mongoose.connection.transaction(async session=>{
  await lockSchedule(tenantId,employeeId,session);const now=new Date();
  const att=await openPunch(tenantId,employeeId,now,session);if(!att)fail(409,'Check in before recording breaks');
  await requireOpenPeriod(tenantId,att.date,att.date,session);
  const opened=att.breaks.find(b=>!b.end);
  if(start){if(opened)fail(409,'A break is already active');att.breaks.push({start:now});}
  else {if(!opened)fail(409,'No active break');opened.end=now;}
  att.breakMinutes=breakDuration(att.breaks.filter(b=>b.end),att.clockIn,now);
  return att.save({session});
 });res.json(row);
};
const adminUpsert = async (req, res) => {
  const { tenantId } = req.user;
  const { employeeId, date, status, method = 'admin', location, notes = '' } = req.body;
  if (req.user.employeeId && String(employeeId)===String(req.user.employeeId)) fail(403,'Ask another reviewer to correct your attendance');
  const day = dayStart(date);
  const clockIn = req.body.clockIn ? new Date(req.body.clockIn) : null;
  const clockOut = req.body.clockOut ? new Date(req.body.clockOut) : null;
  if (!date || !Number.isFinite(+day) || (clockIn && (!Number.isFinite(+clockIn) || +dayStart(clockIn) !== +day)) ||
      (clockOut && (!clockIn || !Number.isFinite(+clockOut) || clockOut < clockIn || clockOut - clockIn > 86400000))) {
    fail(400, 'Enter valid punches within 24 hours, starting on the attendance date');
  }
  const record = await mongoose.connection.transaction(async session => {
    await lockSchedule(tenantId, employeeId, session);
    await requireOpenPeriod(tenantId, day, day, session);
    const shift = await getEmployeeShift(tenantId, employeeId, day);
    const existing=await Attendance.findOne({tenantId,employeeId,date:day}).session(session);
    const breaks=clockIn?(existing?.breaks||[]).map(b=>({start:b.start,end:b.end||clockOut||null})):[];
    const minutes=breakDuration(breaks,clockIn,clockOut);
    const computed = computeStatusFromShift(shift, clockIn, clockOut,minutes);
    return Attendance.findOneAndUpdate({ tenantId, employeeId, date: day }, { $set: {
      ...computed, status: status || (clockIn ? computed.status : 'Absent'), clockIn, clockOut,
      hoursWorked: netHours(clockIn,clockOut,breaks),breaks,breakMinutes:minutes,location:location ?? existing?.location ?? '', notes, method,
    } }, { session, runValidators: true, upsert: true, new: true });
  });
  res.json(record);
};

// ---------- LIST ----------
const list = async (req, res) => {
  const { tenantId, role, employeeId } = req.user;
  const { from, to, status, targetEmployeeId } = req.query;

  const q = { tenantId };
  if (role === 'Employee') q.employeeId = employeeId;
  else if (targetEmployeeId) q.employeeId = targetEmployeeId;

  if (from || to) {
    q.date = {};
    if (from) q.date.$gte = normalizeDate(from);
    if (to) q.date.$lte = normalizeDate(to);
  }
  if (status) q.status = status;

  const rows = await Attendance.find({ $and: [q, await managerScope(req.user, true)] })
    .populate('employeeId', 'name email department location')
    .sort({ date: -1 });

  res.json(rows);
};

// ---------- Summary for employee: today ----------
const meToday = async (req, res) => {
  const { tenantId, employeeId } = req.user;
  const d = normalizeDate(new Date());
  const att = await openPunch(tenantId, employeeId, new Date()) || await Attendance.findOne({ tenantId, employeeId, date: d });
  res.json(att || null);
};

// ---------- auto mark Absent / On-Leave (run daily) ----------
const markDaily = async (forDate = new Date()) => {
  const day = normalizeDate(forDate);

  if ([0, 6].includes(day.getDay())) return;
  // all employees
  const disabled = await User.distinct('_id', { disabled: true });
  const emps = Employee.find({ userId: { $nin: disabled } }, '_id tenantId location').lean().cursor();

  for await (const e of emps) {
    const existing = await Attendance.findOne({ tenantId: e.tenantId, employeeId: e._id, date: day });
    if (existing) continue;

    if (await Holiday.exists({ tenantId: e.tenantId, date: day, isOptional: { $ne: true },
      location: { $in: ['', null, e.location] } })) continue;
    // check approved leave that covers this date
    const onLeave = await Leave.findOne({
      tenantId: e.tenantId,
      employeeId: e._id,
      status: 'Manager_Approved',
      startDate: { $lte: day },
      endDate: { $gte: day },
    }).lean();

    const filter = { tenantId: e.tenantId, employeeId: e._id, date: day };
    const leaveStatus = ['wfh','on-duty'].includes(onLeave?.leaveType) ? 'Present' : onLeave?.isHalfDay ? 'Half-Day' : 'On-Leave';
    await Attendance.updateOne(filter, { $setOnInsert: { status: onLeave ? leaveStatus : 'Absent', method: 'admin',
      notes: onLeave ? 'Auto-marked from approved leave' : 'Auto-marked Absent (no punches)' } }, { upsert: true });
  }
};

module.exports = { getEmployeeShift, computeStatusFromShift,
  punchIn,
  punchOut,
  breakAction,
  adminUpsert,
  list,
  meToday,
  markDaily, // exported for cron
};
