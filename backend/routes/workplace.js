const notices = require('../utils/bulletins');
const router = require('express').Router();
const mongoose = require('mongoose');
const Employee = require('../models/Employee');
const User = require('../models/User');
const Attendance = require('../models/Attendance');
const Holiday = require('../models/Holiday');
const Leave = require('../models/Leave');
const { lockSchedule, requireOpenPeriod, checkWorkingDay } = require('../utils/attendancePolicy');
const Request = require('../models/WorkRequest');
const Bulletin = require('../models/Bulletin');
const Audit = require('../models/AuditLog');
const { pendingServiceActions } = require('../utils/serviceDesk');
const { authMiddleware, roleMiddleware } = require('../middlewares/auth');
const { reportingRoles, validateManager, managerialTitle } = require('../utils/reporting');
const { managerScope, roleModules, assignments, dayStart, fail } = require('../utils/workforce');
const {breakDuration,netHours}=require('../utils/workTime');
const { getEmployeeShift, computeStatusFromShift } = require('../controllers/attendanceController');

router.use(authMiddleware);
const staff = roleMiddleware(['HR', 'Admin']);

router.get('/profiles', staff, (_req, res) => res.json(Object.entries(assignments).map(([name, item]) => ({ name, role:item.role }))));

router.get('/optional-holidays', async (req, res) => {
  const { tenantId, employeeId } = req.user;
  if (!employeeId) return res.json([]);
  res.json(await Holiday.find({ tenantId, isOptional: true, date: { $gte: dayStart() },
    location: { $in: ['', null, req.user.location] } }).select('name date location').sort({ date: 1 }));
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
  const Unlock = require('../models/TimesheetUnlock');
  const approval = reviewer ? await require('../utils/approvers').approvalScope(req.user) : [];
  const date = require('../utils/timesheetDay').today(), todayDay = (new Date(date+'T12:00:00').getDay()+6)%7;
  const [updates, requests, sheets, leaves, mine, serviceActions, tasks, weeks] = await Promise.all([
    Bulletin.find(notices.activeFor(req.user,now)).select(notices.hidden).sort({ publishAt: -1 }).limit(4).lean(),
    reviewer ? Request.countDocuments(pending) : 0,
    reviewer ? Unlock.countDocuments({ tenantId, status:'Pending', $and:approval }) : 0,
    reviewer ? Leave.countDocuments({ tenantId, status:{ $in:['Pending','HR_Approved'] }, $and:approval }) : 0,
    employeeId ? Sheet.exists({ tenantId, employeeId, weekStart: monday, entries: { $elemMatch: { day: todayDay, isBreak: { $ne: true } } } }) : null,
    pendingServiceActions(req.user),
    employeeId?require('../models/ProjectTask').find({tenantId,assigneeId:employeeId,archived:false,historyOnly:{$ne:true},status:{$ne:'Completed'}}).populate('projectId','name archived').select('title projectId status').sort({createdAt:1}).limit(5).lean():[],
    reviewer ? Sheet.countDocuments({tenantId,status:'Pending',totalHours:{$gt:0},$and:approval}) : 0,
  ]);
  const { loggedHours, statusOf } = require('../utils/progress');
  const work = await loggedHours(tenantId, tasks.map(t => t._id));
  tasks.forEach(t => { t.status = statusOf(t, work.get(String(t._id))?.hours); });
  res.json({ updates, requests, sheets:sheets+weeks, leaves, serviceActions, tasks:tasks.filter(t=>t.projectId&&!t.projectId.archived), todayLogged: Boolean(mine) });
});

router.get('/approvals',roleMiddleware(['Admin','HR','Manager']),async(req,res)=>{
 const u=req.user,scope=await managerScope(u),base={tenantId:u.tenantId,$and:[scope,{employeeId:{$ne:u.employeeId}}]};
 const own={tenantId:u.tenantId,$and:await require('../utils/approvers').approvalScope(u)};
 const [requests,sheets,leaves]=await Promise.all([
  Request.find({...base,status:'Pending'}).populate('employeeId','name').sort({createdAt:1}).lean(),
  require('../models/TimesheetUnlock').find({...own,status:'Pending'}).populate('employeeId','name').sort({createdAt:1}).lean(),
  Leave.find({...own,status:{$in:['Pending','HR_Approved']}}).populate('employeeId','name').sort({createdAt:1}).lean()
 ]);
 if (req.query.weeks==='1') {
   const weeks=await require('../models/Timesheet').find({...own,status:'Pending',totalHours:{$gt:0}})
     .populate('employeeId','name').sort({weekStart:1,updatedAt:1}).lean();
   return res.json({requests,sheets,leaves,weeks});
 }
 res.json({requests,sheets,leaves});
});
router.get('/notifications',async(req,res)=>{
 const u=req.user,now=new Date(),start=dayStart(now),end=new Date(+start+7*86400000);
 const taskFilter={tenantId:u.tenantId,assigneeId:u.employeeId,archived:false,historyOnly:{$ne:true},status:{$ne:'Completed'}};
 const monday=dayStart(now);monday.setDate(monday.getDate()-(monday.getDay()+6)%7);
 const [tasks,sheet,punch,leaveNotes,review,unread]=await Promise.all([
  u.employeeId?require('../models/ProjectTask').find(taskFilter).select('title projectId').populate('projectId','name archived dueDate').sort({createdAt:1}).limit(100).lean():[],
  u.employeeId?require('../models/Timesheet').exists({tenantId:u.tenantId,employeeId:u.employeeId,weekStart:monday,entries:{$elemMatch:{day:(new Date(require('../utils/timesheetDay').today()+'T12:00:00').getDay()+6)%7,isBreak:{$ne:true}}}}):null,
  u.employeeId?Attendance.findOne({tenantId:u.tenantId,employeeId:u.employeeId,clockOut:null,clockIn:{$exists:true,$ne:null,$gte:new Date(+now-86400000)}}).select('_id').lean():null,
  require('../models/Notification').find({tenantId:u.tenantId,userId:u._id,read:false}).select('message type relatedId').sort({createdAt:-1}).limit(30).lean(),
  u.role==='Employee'?0:require('../utils/approvers').approvalScope(u).then(scope=>require('../models/TimesheetUnlock').countDocuments({tenantId:u.tenantId,status:'Pending',$and:scope})),
  Bulletin.find({...notices.activeFor(u,now),readBy:{$ne:u._id}}).select('title body kind').sort({publishAt:-1}).limit(100).lean()
 ]);
 const items=tasks.filter(t=>t.projectId&&!t.projectId.archived).map(t=>({id:'task-'+t._id,title:t.title,detail:t.projectId.name+' · '+(t.projectId.dueDate<start?'Project overdue':t.projectId.dueDate<=end?'Project due soon':'Assigned work')+' · '+(t.projectId.dueDate?.toISOString().slice(0,10)||'No deadline'),to:'/projects?project='+t.projectId._id+'&task='+t._id,urgent:t.projectId.dueDate<start}));
 if(u.employeeId&&!sheet)items.push({id:'week',title:'Today’s timesheet',detail:'Not filled yet. It closes at midnight.',to:'/timesheets?view=mine'});
 // Past days are reminded here, once a day, instead of on the timesheet screen.
 if(u.employeeId&&u.modules.includes('Timesheets')){
  const missed=await require('../controllers/timesheetController').pendingDays(u);
  const label=d=>new Date(d+'T12:00:00').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'});
  if(missed.length)items.push({id:'missed-'+require('../utils/timesheetDay').today(),title:'Pending timesheet',detail:'Not filled: '+missed.map(label).join(', ')+'. Use Regularise past days.',to:'/timesheets?view=mine'});
 }
 if(punch)items.push({id:'punch',title:'Open attendance session',detail:'Check out when your workday ends.',to:'/attendance?view=mine'});
 if(review)items.push({id:'review',title:'Timesheet change requests',detail:review+' pending',to:'/approvals'});
 for(const note of leaveNotes)items.push({id:'leave-'+note._id,title:note.type==='Application'?'New job application':note.type==='TimesheetRequest'?'Timesheet request':'Leave update',detail:note.message,to:note.type==='Application'?'/recruitment?candidate='+note.relatedId:note.type==='TimesheetRequest'?'/timesheets':note.type==='LeaveRequest'?'/leaves':'/leaves?view=mine',notificationId:note._id});
 const incoming=unread.map(n=>({id:'notice-'+n._id,bulletinId:n._id,title:n.title,detail:n.body,kind:n.kind,to:'/bulletins?notice='+n._id}));
 res.json([...incoming,...items]);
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
      if (kind === 'Regularisation') await checkWorkingDay(tenantId,employeeId,data.date);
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
        await checkWorkingDay(tenantId,row.employeeId,date);
        if (existing?.status==='On-Leave') fail(409,'An approved absence covers this day.');
        const shift = await getEmployeeShift(tenantId, row.employeeId, date);
        const breaks=(existing?.breaks||[]).map(b=>({start:b.start,end:b.end||row.clockOut,kind:b.kind}));
        const minutes=breakDuration(breaks,row.clockIn,row.clockOut);
        fields = { ...computeStatusFromShift(shift, row.clockIn, row.clockOut,minutes), clockIn: row.clockIn,
          clockOut: row.clockOut, breaks,breakMinutes:minutes,hoursWorked:netHours(row.clockIn,row.clockOut,breaks) };
      } else {
        const holiday = await Holiday.findOne({ _id: row.holidayId, tenantId, isOptional: true, date }).session(session);
        if (!holiday || existing?.clockIn) fail(409, 'The holiday or attendance record has changed');
        fields = { status: 'On-Leave', hoursWorked: 0, overtimeMins: 0, isLate: false };
      }
      const saved = await Attendance.findOneAndUpdate(filter, { $set: { ...fields, method: 'admin', notes: row.kind } }, { upsert: true, new: true, session });
      await require('../utils/breaks').syncPunchBreaks(saved, session);
    }
    Object.assign(row, { status, active: status === 'Approved', decisionNote: decisionNote.trim(), reviewedBy: _id, reviewedAt: new Date() });
    await Audit.create([{ tenantId, userId:_id, action:status.toLowerCase() + ' ' + row.kind.toLowerCase(),
      details:{ requestId:row._id, employeeId:row.employeeId } }], { session });
    return row.save({ session });
  });
  res.json(result);
});

notices.register(router,roleMiddleware);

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
    if ((managerialTitle(employee.designation) && role === 'Employee') || (!managerialTitle(employee.designation) && role === 'Manager')) fail(409,'Change the designation in Employee Directory before changing managerial access');
    await validateManager(tenantId,account._id,managerUserId,session);
    if(role!==account.role||disabled!==!!account.disabled)await require('../utils/projectRules').requireReassignment(tenantId,employee._id,account._id,role,disabled,session);
    if (reportingRoles.includes(account.role) && (disabled || !reportingRoles.includes(role)) &&
        await Employee.exists({ tenantId, managerUserId: account._id }).session(session)) fail(409, 'Reassign direct reports first');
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
