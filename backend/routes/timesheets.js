const router = require('express').Router();
const { authMiddleware, roleMiddleware } = require('../middlewares/auth');
const {
  validateUpsert,
  validateList,
  validateStatus,
  upsertTimesheet,
  listTimesheets,
  updateStatus,
  listAnalytics,
} = require('../controllers/timesheetController');

// Create/Update (Employee self; HR/Admin may upsert for someone)
router.post('/upsert',
  authMiddleware,
  roleMiddleware(['Employee','HR','Manager','Admin']),
  validateUpsert,
  upsertTimesheet
);

// List (Employee sees own; HR/Manager/Admin can filter)
router.get('/',
  authMiddleware,
  roleMiddleware(['Employee','HR','Manager','Admin']),
  validateList,
  listTimesheets
);

// Bulk decisions with the same team scope and self-approval guard.
router.post('/bulk-approve',authMiddleware,roleMiddleware(['Admin','HR','Manager']),async(req,res)=>{
 const {managerScope,fail}=require('../utils/workforce');
 const mongoose=require('mongoose');
 const ids=req.body.ids;
 if(!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(id=>!mongoose.isValidObjectId(id)))fail(400,'Select up to 100 pending timesheets');
 const Sheet=require('../models/Timesheet'),Audit=require('../models/AuditLog');
 const u=req.user,scope=await managerScope(u);
 const approved=await mongoose.connection.transaction(async session=>{
  const eligible=await Sheet.find({tenantId:u.tenantId,_id:{$in:ids},status:'Pending',$and:[scope,{employeeId:{$ne:u.employeeId}}]}).select('_id').session(session);
  const keys=eligible.map(x=>x._id);
  if(keys.length!==new Set(ids.map(String)).size)fail(409,'Some selected sheets are no longer eligible. Refresh and try again.');
  await Sheet.updateMany({_id:{$in:keys},tenantId:u.tenantId,status:'Pending'},{$set:{status:'Approved',approverId:u._id,rejectReason:''}},{session});
  await Audit.create(keys.map(id=>({tenantId:u.tenantId,userId:u._id,action:'updated timesheet status',details:{timesheetId:id,to:'Approved'}})),{session,ordered:true});
  return keys;
 });res.json({approved});
});

// Approve/Reject
router.put('/:id/status',
  authMiddleware,
  roleMiddleware(['HR','Manager','Admin']),
  validateStatus,
  updateStatus
);

// Analytics (approved only)
router.get('/analytics',
  authMiddleware,
  roleMiddleware(['HR','Manager','Admin']),
  listAnalytics
);

module.exports = router;
