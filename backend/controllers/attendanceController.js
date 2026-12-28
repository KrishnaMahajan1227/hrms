const Company = require('../models/Company');
const { resolveWeeklyOffs } = require('../utils/weeklyOff');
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
const { syncPunchBreaks } = require('../utils/breaks');
const verification = require('./punchVerification');
const { requireOpenPeriod, lockSchedule, checkWorkingDay, fullAbsence, approvedLeave } = require('../utils/attendancePolicy');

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
    const proof = await verification.verify(req,'punch-in',date,now);
    const shift = await getEmployeeShift(tenantId, employeeId, date);
    const row = att || new Attendance({ tenantId, employeeId, date });
    Object.assign(row, computeStatusFromShift(shift, now, null), { clockIn: now, clockOut: null,
      method: 'web', location: '', notes: '', breaks:[], breakMinutes:0 });
    await verification.store(row,proof);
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
    const proof = await verification.verify(req,'punch-out',att.date,now);
    const shift = await getEmployeeShift(tenantId, employeeId, att.date);
    for(const b of att.breaks||[])if(!b.end)b.end=now;
    const minutes=breakDuration(att.breaks,att.clockIn,now);
    Object.assign(att, computeStatusFromShift(shift, att.clockIn, now,minutes), { clockOut: now,breakMinutes:minutes,
      hoursWorked: netHours(att.clockIn,now,att.breaks) });
    await verification.store(att,proof);
    await att.save({ session });
    await syncPunchBreaks(att, session);
    return att;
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
  if(start){if(opened)fail(409,'A break is already active');att.breaks.push({start:now,kind:['lunch','short'].includes(req.body?.kind)?req.body.kind:undefined});}
  else {if(!opened)fail(409,'No active break');opened.end=now;}
  att.breakMinutes=breakDuration(att.breaks.filter(b=>b.end),att.clockIn,now);
  await att.save({session});
  if(!start)await syncPunchBreaks(att,session);
  return att;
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
    if (clockIn || status !== 'On-Leave') await checkWorkingDay(tenantId,employeeId,day);
    const shift = await getEmployeeShift(tenantId, employeeId, day);
    const existing=await Attendance.findOne({tenantId,employeeId,date:day}).session(session);
    const breaks=clockIn?(existing?.breaks||[]).map(b=>({start:b.start,end:b.end||clockOut||null,kind:b.kind})):[];
    const minutes=breakDuration(breaks,clockIn,clockOut);
    const computed = computeStatusFromShift(shift, clockIn, clockOut,minutes);
    const saved = await Attendance.findOneAndUpdate({ tenantId, employeeId, date: day }, { $set: {
      ...computed, status: status || (clockIn ? computed.status : 'Absent'), clockIn, clockOut,
      hoursWorked: netHours(clockIn,clockOut,breaks),breaks,breakMinutes:minutes,location:location ?? existing?.location ?? '', notes, method,
    } }, { session, runValidators: true, upsert: true, new: true });
    await syncPunchBreaks(saved, session);
    return saved;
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

  const query = Attendance.find({ $and: [q, await managerScope(req.user, true)] });
  // Existing integrations may still request the original array response.
  if (req.query.page !== undefined) {
    const page = Number(req.query.page), size = 50;
    if (!Number.isSafeInteger(page) || page < 1 || page > 1000000) fail(400,'Invalid page');
    const rows = await query.sort({date:-1,_id:-1}).skip((page-1)*size).limit(size+1)
      .populate({path:'employeeId',select:'name',match:{tenantId}}).lean();
    return res.json({rows:rows.slice(0,size), hasMore:rows.length>size});
  }
  res.json(await query.populate('employeeId','name email department location').sort({date:-1}));
};

// Read a bounded calendar using the authenticated profile only. A caller cannot
// substitute a tenant, employee or office in the query string.
async function personalCalendar(req, res) {
  const { tenantId, employeeId, location, modules } = req.user;
  if (!employeeId) fail(404, 'Employee profile not linked');
  const { from, to } = req.query;
  const valid = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(+dayStart(value)) && dayStart(value).toLocaleDateString('en-CA') === value;
  if (!valid(from) || !valid(to)) fail(400, 'Choose valid calendar dates.');
  const start = dayStart(from), end = dayStart(to);
  if (end < start || end - start > 45 * 86400000) fail(400, 'Choose a single calendar month.');
  const date = { $gte:start, $lte:end };
  const includeLeave = modules.includes('LeaveManagement');
  const [profile, today, records, holidays, leaves] = await Promise.all([
    Employee.findOne({ _id:employeeId, tenantId }).select('leaveBalance location'),
    todayRecord(tenantId, employeeId),
    Attendance.find({ tenantId, employeeId, date }).sort({ date:-1 }).lean(),
    includeLeave ? Holiday.find({ tenantId, date:{...date,$lte:new Date(+end+86400000-1)},
      location:{ $in:['',null,location] } }).sort({ date:1 }).lean() : [],
    includeLeave ? Leave.find({ tenantId, employeeId, status:'Manager_Approved',
      startDate:{ $lt:new Date(+end+86400000) }, endDate:{ $gte:start } })
      .select('startDate endDate leaveType status isHalfDay halfDaySession reason').sort({ startDate:1 }).lean() : [],
  ]);
  if (!profile) fail(404, 'Employee profile not linked');
  res.json({ profile, today, records, holidays, leaves, weeklyOffs: req.user.weeklyOffs });
}

// Overnight open punches take precedence, even when a calendar row for today exists.
async function todayRecord(tenantId, employeeId) {
  const now = new Date();
  const [open, today] = await Promise.all([
    openPunch(tenantId, employeeId, now).lean(),
    Attendance.findOne({tenantId, employeeId, date:dayStart(now)}).lean()
  ]);
  if (open || today?.clockIn || !employeeId) return open || today || null;
  if (fullAbsence(await approvedLeave(tenantId,employeeId,dayStart(now))))
    return { ...today, status:'On-Leave', date:dayStart(now) };
  return today || null;
}

const meToday = async (req, res) => {
  const { tenantId, employeeId } = req.user;
  res.json(await todayRecord(tenantId, employeeId));
};

// ---------- auto mark Absent / On-Leave (run daily) ----------
const markDaily = async (forDate = new Date()) => {
  const day = normalizeDate(forDate);

  // Each company has its own weekly offs.
  const companies = await Company.find().select('tenantId name weeklyOffs').lean();
  const offs = new Map(companies.map(c => [c.tenantId, resolveWeeklyOffs(c)]));
  // all employees
  const disabled = await User.distinct('_id', { disabled: true });
  const emps = Employee.find({ userId: { $nin: disabled } }, '_id tenantId location').lean().cursor();

  for await (const e of emps) {
    if ((offs.get(e.tenantId) || resolveWeeklyOffs()).includes(day.getDay())) continue;
    const existing = await Attendance.findOne({ tenantId: e.tenantId, employeeId: e._id, date: day });
    if (existing) continue;

    if (await Holiday.exists({ tenantId: e.tenantId, date: day, isOptional: { $ne: true },
      location: { $in: ['', null, e.location] } })) continue;
    // check approved leave that covers this date
    const onLeave = await approvedLeave(e.tenantId,e._id,day);

    const filter = { tenantId: e.tenantId, employeeId: e._id, date: day };
    const leaveStatus = ['wfh','on-duty'].includes(onLeave?.leaveType) ? 'Present' : onLeave?.isHalfDay ? 'Half-Day' : 'On-Leave';
    await Attendance.updateOne(filter, { $setOnInsert: { status: onLeave ? leaveStatus : 'Absent', method: 'admin',
      notes: onLeave ? 'Auto-marked from approved leave' : 'Auto-marked Absent (no punches)' } }, { upsert: true });
  }
};

module.exports = { personalCalendar, getEmployeeShift, computeStatusFromShift,
  punchIn,
  punchOut,
  breakAction,
  adminUpsert,
  list,
  meToday,
  markDaily, // exported for cron
};
