const mongoose = require('mongoose');
const Sheet = require('../models/Timesheet');
const Employee = require('../models/Employee');
const Audit = require('../models/AuditLog');
const Notification = require('../models/Notification');
const { approvalScope, approverUsers } = require('../utils/approvers');
const { fail } = require('../utils/workforce');
const { today } = require('../utils/timesheetDay');
const { weekOf } = require('../utils/projectRules');

const valid = id => typeof id==='string' && mongoose.isObjectIdOrHexString(id);
const label = row => row.weekStart.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
const stale = () => fail(409,'A selected week changed or is no longer available. Refresh and review the selection.');
const audit = (user,row,status) => ({ tenantId:user.tenantId, userId:user._id, action:'updated timesheet status',
  details:{ timesheetId:row._id, employeeId:row.employeeId, status } });

async function submit(req,res) {
  const u=req.user, {tenantId, employeeId}=u;
  const {revision,withdraw=false}=req.body || {};
  if(!employeeId) fail(403,'Link your employee profile first.');
  if(!valid(req.params.id) || typeof revision!=='string' || typeof withdraw!=='boolean') fail(400,'Select a saved week.');
  const result=await mongoose.connection.transaction(async session=>{
    const sheet=await Sheet.findOne({_id:req.params.id,tenantId,employeeId});
    if(!sheet || sheet.updatedAt?.toISOString()!==revision ||
      (withdraw ? sheet.status!=='Pending' : !['Draft','Rejected'].includes(sheet.status))) stale();
    if(!withdraw){
      if(!(sheet.totalHours>0) || sheet.weekStart>weekOf(today()).weekStart) fail(400,'Add work to this week before submitting.');
      const emp=await Employee.findOne({_id:employeeId,tenantId});
      const reviewers=await approverUsers(tenantId,emp,session);
      if(!reviewers.length) fail(409,'Ask HR to assign a reviewer before submitting.');
      await Notification.insertMany(reviewers.map(r=>({tenantId,userId:r._id,type:'TimesheetRequest',
        relatedId:sheet._id,message:emp.name+' submitted the week of '+label(sheet)+' for approval.'})),{ordered:true});
    }
    sheet.status=withdraw?'Draft':'Pending';
    sheet.rejectReason='';
    sheet.approverId=null;
    await sheet.save();
    await Audit.create(audit(u,sheet,sheet.status));
    return {status:sheet.status};
  });
  res.json(result);
}

async function decide(req,res) {
  const {tenantId,_id:userId}=req.user;
  const {ids,revisions,reason}=req.body||{};
  const rejecting=req.path==='/bulk-reject';
  const status=rejecting?'Rejected':'Approved';
  if(!Array.isArray(ids)||!ids.length||ids.length>50||!ids.every(valid)||
     new Set(ids.map(id=>id.toLowerCase())).size!==ids.length) fail(400,'Select 1–50 distinct pending weeks.');
  if(rejecting && (typeof reason!=='string'||!reason.trim()||reason.length>500)) fail(400,'Give a reason up to 500 characters.');
  const note=rejecting?reason.trim():'';
  await mongoose.connection.transaction(async()=>{
    const filter={tenantId,_id:{$in:ids},status:'Pending',$and:await approvalScope(req.user)};
    const rows=await Sheet.find(filter).select('employeeId updatedAt totalHours weekStart').lean();
    if(rows.length!==ids.length || rows.some(r=>!(r.totalHours>0) ||
      (revisions!==undefined && revisions?.[String(r._id)]!==r.updatedAt?.toISOString()))) stale();
    const staff=await Employee.find({tenantId,_id:{$in:rows.map(r=>r.employeeId)}}).select('userId').lean();
    const accounts=new Map(staff.map(e=>[String(e._id),e.userId]));
    if(rows.some(r=>String(accounts.get(String(r.employeeId)))===String(userId))) stale();
    const result=await Sheet.updateMany(filter,{$set:{status,rejectReason:note,approverId:userId}});
    if(result.modifiedCount!==ids.length) stale();
    await Audit.insertMany(rows.map(r=>audit(req.user,r,status)),{ordered:true});
    const notices=rows.map(r=>({tenantId,userId:accounts.get(String(r.employeeId)),relatedId:r._id,
      type:'TimesheetRequest',message:'Week of '+label(r)+(rejecting?' returned for changes. '+note:' approved.')})).filter(n=>n.userId);
    if(notices.length) await Notification.insertMany(notices,{ordered:true});
  });
  res.json({status,count:ids.length});
}

module.exports={submit,decide};
