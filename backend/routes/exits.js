const router = require('express').Router();
const mongoose = require('mongoose');
const Exit = require('../models/ExitClearance');
const User = require('../models/User');
const Employee = require('../models/Employee');
const Audit = require('../models/AuditLog');
const { authMiddleware, roleMiddleware } = require('../middlewares/auth');
const { fail, dayStart } = require('../utils/workforce');

router.use(authMiddleware);
const steps = {
  'Project handover':'Manager', 'Equipment return':'IT operations', 'Access review':'Security officer',
  'Workplace clearance':'Facilities coordinator', 'Final settlement':'Finance controller', 'HR documents':'HR',
};
function canClear(user, employee, name) {
  if (!employee || String(employee._id)===String(user.employeeId)) return false;
  if (user.role==='Admin') return true;
  if (steps[name]==='Manager') return user.role==='Manager' && String(employee.managerUserId)===String(user._id);
  return steps[name]===user.role || steps[name]===user.duty;
}
router.get('/', async (req,res) => {
  const user=req.user;
  const q={tenantId:user.tenantId};
  if (req.query.before) {
    if (!mongoose.isObjectIdOrHexString(req.query.before)) fail(400,'Invalid page');
    q._id={$lt:req.query.before};
  }
  const staff=['Admin','HR'].includes(user.role);
  if (!staff && !Object.values(steps).includes(user.duty)) {
    const ids=user.role==='Manager' ? await Employee.distinct('_id',{tenantId:user.tenantId,managerUserId:user._id}) : [];
    q.employeeId={$in:[...ids,user.employeeId].filter(Boolean)};
  }
  const rows=await Exit.find(q).populate('employeeId','name managerUserId').populate('steps.by','name')
    .sort({_id:-1}).limit(26).lean();
  const items=rows.slice(0,25).map(row => {
    const own=String(row.employeeId?._id)===String(user.employeeId);
    const open=row.status==='In clearance';
    const ready=row.steps.every(s => s.at);
    return { ...row, canCancel:open && !own && staff,
      canFinish:open && !own && ready && user.role==='Admin' && row.lastDay<=dayStart(),
      steps:row.steps.map(s => {
        const canSeeNote=staff || own || canClear(user,row.employeeId,s.name);
        return { name:s.name, at:s.at, by:canSeeNote?s.by:undefined, note:canSeeNote?s.note:undefined, canClear:open && !s.at && canClear(user,row.employeeId,s.name) };
      }) };
  });
  res.json({items,next:rows.length>25?String(items[24]._id):null});
});

router.post('/', roleMiddleware(['Admin','HR']), async (req,res) => {
  const {tenantId,_id:userId}=req.user;
  const {employeeId,lastDay}=req.body;
  const date=new Date(lastDay+'T00:00:00Z');
  if (!/^\d{4}-\d\d-\d\d$/.test(lastDay) || !Number.isFinite(+date) || date.toISOString().slice(0,10)!==lastDay) fail(400,'Choose a valid last working day');
  const row=await mongoose.connection.transaction(async () => {
    const employee=await Employee.findOne({_id:employeeId,tenantId});
    const account=employee && await User.findOne({_id:employee.userId,tenantId,disabled:{$ne:true}});
    if (!account || account.role==='Admin' || account._id.equals(userId) || (account.role==='HR' && req.user.role!=='Admin')) fail(403,'Choose an eligible active employee');
    const result=await Exit.create({tenantId,employeeId,lastDay:dayStart(lastDay),createdBy:userId,steps:Object.keys(steps).map(name=>({name}))});
    await Audit.create({tenantId,userId,action:'opened exit clearance',details:{employeeId,exitId:result._id}});
    return result;
  });
  res.status(201).json({_id:row._id});
});

router.put('/:id', async (req,res) => {
  const user=req.user;
  const {action,step,note=''}=req.body;
  await mongoose.connection.transaction(async () => {
    const row=await Exit.findOne({_id:req.params.id,tenantId:user.tenantId,status:'In clearance'});
    if (!row) fail(409,'This clearance is unavailable or closed');
    const employee=await Employee.findOne({_id:row.employeeId,tenantId:user.tenantId});
    if (!employee || employee._id.equals(user.employeeId)) fail(403,'Another staff member must complete this action');
    if (action==='clear') {
      const item=row.steps.find(s=>s.name===step);
      if (!item || !canClear(user,employee,step)) fail(403,'This clearance belongs to another function');
      if (item.at) fail(409,'This step has already been cleared');
      if (typeof note!=='string' || !note.trim() || note.length>400) fail(400,'Enter a clearance note of up to 400 characters');
      Object.assign(item,{by:user._id,at:new Date(),note:note.trim()});
    } else if (action==='cancel' && ['HR','Admin'].includes(user.role)) {
      row.status='Cancelled'; row.closedAt=new Date();
    } else if (action==='complete' && user.role==='Admin') {
      if (row.steps.some(s=>!s.at) || row.lastDay>dayStart()) fail(409,'All steps must be cleared and the last working day reached');
      if (await Employee.exists({tenantId:user.tenantId,managerUserId:employee.userId})) fail(409,'Reassign direct reports before completing the exit');
      const account=await User.findOneAndUpdate({_id:employee.userId,tenantId:user.tenantId,role:{$ne:'Admin'}},
        {$set:{disabled:true},$inc:{sessionVersion:1}});
      if (!account) fail(409,'This account cannot be disabled');
      row.status='Completed'; row.closedAt=new Date();
    } else fail(403,'Action unavailable for this role');
    await row.save();
    await Audit.create({tenantId:user.tenantId,userId:user._id,action:'exit clearance · '+(action==='clear'?step:action),details:{exitId:row._id,employeeId:employee._id}});
  });
  res.sendStatus(204);
});
module.exports=router;
