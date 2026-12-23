const { managerScope } = require('../utils/workforce');
const { body, query, validationResult } = require('express-validator');
const Timesheet = require('../models/Timesheet');
const Employee = require('../models/Employee');
const AuditLog = require('../models/AuditLog');
const Task = require('../models/ProjectTask');
const {validateEntries,same} = require('../utils/projectRules');

const toMonday = (d) => {
  const x = new Date(d);
  if (isNaN(x)) return null;
  // treat Monday as 0 .. Sunday as 6
  const dow = (x.getDay() + 6) % 7; // JS: 0=Sun -> shift to Mon=0
  x.setDate(x.getDate() - dow);
  x.setHours(0,0,0,0);
  return x;
};


// ---------- Validators ----------
const validateUpsert = [
  body('employeeId').optional().isMongoId(),
  body('weekStart').isISO8601().withMessage('weekStart (ISO date) is required'),
  body('entries').isArray({ min: 1, max: 100 }).withMessage('entries[] required'),
  body('entries.*.day').isInt({ min: 0, max: 6 }),
  body('entries.*.hours').isFloat({ min: 0, max: 24 }),
  body('entries.*.billedHours').optional({nullable:true}).isFloat({ min: 0, max: 24 }),
  body('entries.*.taskId').optional({nullable:true,checkFalsy:true}).isMongoId(),
  body('entries.*.projectId').optional({nullable:true,checkFalsy:true}).isMongoId(),
  body('entries.*.project').optional().isString(),
  body('entries.*.task').optional().isString(),
  body('entries.*.notes').optional().isString(),
];

const validateList = [
  query('employeeId').optional().isMongoId(),
  query('weekStart').optional().isISO8601(),
];

const validateStatus = [
  body('status').isIn(['Approved','Rejected']).withMessage('Invalid status'),
  body('rejectReason').optional().isString(),
];

// ---------- Create/Update (Employee self; HR/Admin can also upsert on behalf) ----------
const upsertTimesheet = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { tenantId, role, employeeId: userEmployeeId, _id: actorId } = req.user;
  const { employeeId: bodyEmpId, weekStart, entries } = req.body;

  try {
    const employeeId = role === 'Employee' ? userEmployeeId : (bodyEmpId || userEmployeeId);
    if (!employeeId) return res.status(400).json({ message: 'Employee not linked' });

    // Employee can only upsert their own sheet
    if (role === 'Employee' && String(employeeId) !== String(userEmployeeId)) {
      return res.status(403).json({ message: 'Unauthorized' });
    }

    // ensure employee exists in this tenant
    const emp = await Employee.findOne({ _id: employeeId, tenantId }).select('_id');
    if (!emp) return res.status(404).json({ message: 'Employee not found' });

    const ws = toMonday(weekStart);
    if (!ws) return res.status(400).json({ message: 'Invalid weekStart' });

    // basic sanity: guard per-day sum <= 24 (optional but good)
    const dayHours = new Array(7).fill(0);
    for (const e of entries) dayHours[e.day] += Number(e.hours || 0);
    if (dayHours.some(h => h > 24)) {
      return res.status(400).json({ message: 'Daily hours cannot exceed 24' });
    }

    const previous = await Timesheet.findOne({tenantId,employeeId,weekStart:ws}).lean();
    if (previous && ['Approved','Pending'].includes(previous.status)) return res.status(409).json({message:'Submitted and approved weeks are locked'});
    if (req.body.revision !== undefined && String(req.body.revision || '') !== String(previous?.updatedAt?.toISOString() || '')) return res.status(409).json({message:'Timesheet changed elsewhere. Reload the week before saving.'});
    // Resolve the distinct assignments once, including when a week repeats a task.
    const ids = [...new Set(entries.map(e=>e.taskId).filter(Boolean))];
    const linked = ids.length ? await Task.find({_id:{$in:ids},tenantId,assigneeId:employeeId,archived:false})
      .select('title projectId startDate dueDate historyOnly plannedDates description')
      .populate({path:'projectId',select:'name archived',match:{tenantId}}).lean() : [];
    const byId = new Map(linked.map(t=>[String(t._id),t]));
    const normalized = [];
    for(const entry of entries){
      if(!entry.taskId){normalized.push({...entry,taskId:undefined,projectId:undefined});continue;}
      const task = byId.get(String(entry.taskId).toLowerCase());
      const old = previous?.entries.find(e=>same(e.taskId,entry.taskId)&&Number(e.day)===Number(entry.day));
      if (task?.historyOnly || task?.plannedDates?.length) {
        const workDate = new Date(ws);
        workDate.setDate(workDate.getDate()+Number(entry.day));
        const date = workDate.toLocaleDateString('en-CA');
        if (!old && (date<task.startDate.toISOString().slice(0,10) || date>task.dueDate.toISOString().slice(0,10)))
          return res.status(400).json({message:'Choose a task scheduled for this work date.'});
        if (+entry.hours>0 && workDate>new Date())
          return res.status(400).json({message:'Cannot log future work.'});
      }
      if(!task || !task.projectId || task.projectId.archived){
        if(!old) return res.status(403).json({message:'Choose a task assigned to this employee'});
        // Historical rows remain editable only in an unlocked week, without altering identity.
        normalized.push({...entry,project:old.project,task:old.task,projectId:old.projectId,taskId:old.taskId});
      }else {
        // Keep the original label and billing mark on saved V6 hours after a phase changes scope.
        const historical=old?.hours>0 && same(old.projectId,task.projectId._id) &&
          task.description?.startsWith('Worklane V7 • ') && old.task && old.task!==task.title;
        normalized.push({...entry,taskId:task._id,projectId:task.projectId._id,project:task.projectId.name,task:historical?old.task:task.title});
      }
    }
    const totalHours = validateEntries(normalized);
    // Only a manager or admin decides billing. Keep their mark while the hours are unchanged.
    if (role !== 'Admin') for (const e of normalized) {
      const old = previous?.entries.find(o => same(o.taskId, e.taskId) && same(o.projectId, e.projectId) && o.task === (e.task || '') && Number(o.day) === Number(e.day));
      e.billedHours = old && Number(old.hours) === Number(e.hours) ? old.billedHours : undefined;
    }
    // Billed time can never exceed the time logged on the same row.
    for (const e of normalized) if (e.billedHours != null) e.billedHours = Math.min(Number(e.billedHours), Number(e.hours));
    const status = req.body.status === 'Draft' ? 'Draft' : 'Pending';
    if (status === 'Pending' && totalHours <= 0) return res.status(400).json({ message: 'Add hours before submitting' });
    if (role === 'Manager' && String(employeeId) !== String(userEmployeeId)) return res.status(403).json({ message: 'Submit only your own week' });

    const doc = await Timesheet.findOneAndUpdate(
      { tenantId, employeeId, weekStart: ws, status: { $nin: ['Approved', 'Pending'] }, ...(previous ? {updatedAt:previous.updatedAt} : {}) },
      {
        $set: {
          entries:normalized,
          totalHours,
          // any edit moves to Pending (unless already Approved and only approvers change it later)
          status,
          approverId: null,
          rejectReason: '',
        },
      },
      { upsert: !previous, new: true, runValidators:true }
    );

    if (!doc) return res.status(409).json({message:'Timesheet changed elsewhere. Reload before saving.'});
    await new AuditLog({
      tenantId,
      userId: actorId,
      action: 'upserted timesheet',
      details: { timesheetId: doc._id, employeeId, weekStart: ws, totalHours },
    }).save();

    res.status(200).json(doc);
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ message: 'Submitted and approved weeks are locked' });
    if(err.status) return res.status(err.status).json({message:err.message});
    console.error('upsertTimesheet error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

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

// ---------- Approve / Reject (HR / Manager / Admin) ----------
const updateStatus = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { tenantId, role, _id: actorId } = req.user;
  if (!['HR','Manager','Admin'].includes(role)) {
    return res.status(403).json({ message: 'Unauthorized' });
  }

  const { id } = req.params;
  const { status, rejectReason } = req.body;

  try {
    if (status === 'Rejected' && !rejectReason?.trim()) return res.status(400).json({ message: 'Enter a rejection reason' });
    const doc = await Timesheet.findOneAndUpdate({
      _id: id, tenantId, status: 'Pending', $and: [await managerScope(req.user), { employeeId: { $ne: req.user.employeeId } }],
    }, { $set: { status, rejectReason: status === 'Rejected' ? rejectReason.trim() : '', approverId: actorId } }, { new: true });
    if (!doc) return res.status(409).json({ message: 'No pending timesheet available to review' });

    await new AuditLog({
      tenantId,
      userId: actorId,
      action: 'updated timesheet status',
      details: { timesheetId: doc._id, to: status },
    }).save();

    res.json(doc);
  } catch (err) {
    console.error('updateStatus error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// ---------- Analytics ----------
const listAnalytics = async (req, res) => {
  const { tenantId } = req.user;
  const { from, to } = req.query; // optional ISO dates (weekStart range)
  try {
    const match = { tenantId, status: 'Approved', ...await managerScope(req.user) };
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

module.exports = {
  validateUpsert,
  validateList,
  validateStatus,
  upsertTimesheet,
  listTimesheets,
  updateStatus,
  listAnalytics,
};
