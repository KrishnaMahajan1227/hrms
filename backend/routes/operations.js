const router = require('express').Router();
const mongoose = require('mongoose');
const Case = require('../models/ServiceCase');
const Audit = require('../models/AuditLog');
const User = require('../models/User');
const Attendance = require('../models/Attendance');
const Leave = require('../models/Leave');
const Timesheet = require('../models/Timesheet');
const { authMiddleware, roleMiddleware } = require('../middlewares/auth');
const { dayStart, fail } = require('../utils/workforce');

router.use(authMiddleware);
const { queues, expense, serviceRights } = require('../utils/serviceDesk');
const active = ['Open','In progress','Awaiting approval','Approved'];
const pageSize = 25;
const summaryRights = roleMiddleware(['Admin','HR'], ['Executive']);
const auditRights = roleMiddleware(['Admin'], ['Internal auditor']);

function olderThan(cursor) {
  if (!cursor) return {};
  if (!mongoose.isObjectIdOrHexString(cursor)) fail(400, 'Invalid page');
  return { _id:{ $lt:new mongoose.Types.ObjectId(cursor) } };
}
function pageOf(rows) {
  return { items:rows.slice(0,pageSize), next:rows.length > pageSize ? String(rows[pageSize-1]._id) : null };
}
function available(row, user, rights) {
  const own = String(row.employeeId?._id || row.employeeId) === String(user.employeeId);
  const handles = rights.categories.includes(row.category);
  if (own) return ['Open','Awaiting approval'].includes(row.status) ? ['Withdrawn'] : [];
  if (row.category === expense) {
    if (row.status === 'Awaiting approval' && (user.role === 'Admin' ||
      rights.reports.some(id => id.equals(row.employeeId?._id || row.employeeId)))) return ['Approved','Rejected'];
    if (row.status === 'Approved' && handles) return ['Reimbursed','Returned'];
    return [];
  }
  if (!handles) return [];
  if (row.status === 'Open') return ['In progress'];
  if (row.status === 'In progress' && (user.role === 'Admin' || String(row.handler?._id || row.handler) === String(user._id))) return ['Resolved'];
  return [];
}

router.get('/cases', async (req,res) => {
  const rights = await serviceRights(req.user);
  const mine = req.query.view !== 'queue';
  const scopes = [{category:{ $in:rights.categories.filter(category => category !== expense) }}];
  if (rights.categories.includes(expense)) scopes.push({ category:expense, ...(req.user.role === 'Admin' ? {} :
    { status:{ $in:['Approved','Reimbursed','Returned'] } }) });
  if (rights.reports.length) scopes.push({ category:expense, employeeId:{ $in:rights.reports } });
  const filter = mine ? { employeeId:req.user.employeeId } : { $or:scopes };
  if (req.query.status === 'active') filter.status = { $in:active };
  const rows = await Case.find({ ...filter, tenantId:req.user.tenantId, ...olderThan(req.query.before) }).sort({_id:-1}).limit(pageSize+1)
    .populate('employeeId','name').populate('handler','name').populate('events.by','name').lean();
  const page = pageOf(rows);
  page.items = page.items.map(row => ({ ...row, actions:available(row,req.user,rights) }));
  res.json({ ...page, categories:Object.keys(queues), hasQueue:rights.categories.length>0 || req.user.role==='Manager' });
});

router.post('/cases', async (req,res) => {
  const { tenantId, employeeId, _id } = req.user;
  if (!employeeId) fail(403,'A linked employee profile is required');
  const { category, subject, description, requestKey } = req.body;
  if (requestKey !== undefined && (typeof requestKey !== 'string' || !/^[a-f0-9-]{32,36}$/i.test(requestKey))) fail(400,'Invalid submission reference');
  if (!Object.hasOwn(queues,category) || typeof subject !== 'string' || typeof description !== 'string') fail(400,'Enter the request details');
  const row = new Case({ tenantId, employeeId, category, subject, description, requestKey, status:category===expense?'Awaiting approval':'Open' });
  if (category === expense) {
    const { amount, spentOn, receipt } = req.body;
    if (!/^\d{1,8}(\.\d{1,2})?$/.test(String(amount)) || Number(amount) <= 0) fail(400,'Enter a positive INR amount with up to two decimal places');
    const utc = new Date(spentOn+'T00:00:00Z');
    if (!/^\d{4}-\d\d-\d\d$/.test(spentOn) || !Number.isFinite(+utc) || utc.toISOString().slice(0,10)!==spentOn || dayStart(spentOn) > dayStart()) fail(400,'Choose a valid expense date through today');
    if (receipt && (!URL.canParse(receipt) || new URL(receipt).protocol !== 'https:')) fail(400,'Use an HTTPS receipt link');
    Object.assign(row,{ amountPaise:Math.round(Number(amount)*100), spentOn:dayStart(spentOn), receipt:receipt || undefined });
  }
  row.events.push({ status:row.status, by:_id, at:new Date() });
  const lookup = { tenantId, employeeId, requestKey };
  const replay = async () => {
    const previous = await Case.findOne(lookup);
    if (!previous) return null;
    for (const field of ['category','subject','description','amountPaise','spentOn','receipt']) {
      if (String(previous[field] ?? '') !== String(row[field] ?? '')) fail(409,'This submission reference was used for a different request');
    }
    return previous;
  };
  let saved;
  try {
    saved = await mongoose.connection.transaction(async () => {
      const previous = requestKey && await replay();
      if (previous) return previous;
      await row.save();
      await Audit.create({ tenantId, userId:_id, action:'submitted '+category.toLowerCase(), details:{ caseId:row._id } });
      return row;
    });
  } catch (error) {
    if (!requestKey || error.code!==11000) throw error;
    saved = await replay();
    if (!saved) throw error;
  }
  res.status(201).json({ _id:saved._id, status:saved.status });
});

router.put('/cases/:id', async (req,res) => {
  const { tenantId, _id } = req.user;
  const { status, note='' } = req.body;
  if (typeof note !== 'string' || note.length>600 || (['Resolved','Rejected','Reimbursed','Returned'].includes(status) && !note.trim())) {
    fail(400,'Enter the decision reason or reimbursement reference (up to 600 characters)');
  }
  await mongoose.connection.transaction(async () => {
    const row = await Case.findOne({ _id:req.params.id, tenantId });
    const rights = await serviceRights(req.user);
    if (!row || !available(row,req.user,rights).includes(status)) fail(409,'This action is unavailable. Refresh the request.');
    if (status==='In progress' || status==='Reimbursed') row.handler = _id;
    row.status = status;
    row.events.push({ status, by:_id, at:new Date(), note:note.trim() });
    await row.save();
    await Audit.create({tenantId, userId:_id, action:row.category.toLowerCase()+' · '+status.toLowerCase(), details:{caseId:row._id}});
  });
  res.sendStatus(204);
});

router.get('/audit', auditRights, async (req,res) => {
  const rows = await Audit.find({ tenantId:req.user.tenantId, ...olderThan(req.query.before) })
    .select('action userId createdAt').sort({_id:-1}).limit(pageSize+1).populate('userId','name').lean();
  res.json(pageOf(rows));
});

router.get('/insights', summaryRights, async (req,res) => {
  const { tenantId } = req.user;
  const today = dayStart();
  const [teams, time, leaves, sheets, cases] = await Promise.all([
    User.aggregate([{ $match:{tenantId, disabled:{$ne:true}} }, { $lookup:{ from:'employees', localField:'_id', foreignField:'userId', as:'profile' } },
      { $unwind:'$profile' }, { $match:{ 'profile.tenantId':tenantId } }, { $group:{ _id:'$profile.department', count:{$sum:1} } }, { $sort:{ count:-1, _id:1 } }]),
    Attendance.aggregate([{ $match:{tenantId,date:today} },{ $group:{ _id:'$status', count:{$sum:1} } }]),
    Leave.countDocuments({tenantId,status:{$in:['Pending','HR_Approved']}}),
    require('../models/TimesheetUnlock').countDocuments({tenantId,status:'Pending'}),
    Case.aggregate([{ $match:{tenantId,status:{$in:active}} },{ $group:{ _id:'$category', count:{$sum:1} } },{ $sort:{_id:1} }]),
  ]);
  res.json({ asOf:new Date(), teams, time, leaves, sheets, cases });
});

module.exports = router;
