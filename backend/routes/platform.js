const router=require('express').Router();
const mongoose=require('mongoose');
const {randomUUID}=require('node:crypto');
const Company=require('../models/Company');
const User=require('../models/User');
const Audit=require('../models/AuditLog');
const {authMiddleware,roleMiddleware}=require('../middlewares/auth');
const limit=require('../middlewares/authLimit');
const bcrypt=require('bcryptjs');
const {passwordError}=require('../utils/password.js');
const {ownerEmail,platformTenant}=require('../utils/platform');
const {fail,roleModules}=require('../utils/workforce');

function field(value,max,label='Company name'){
  if(typeof value!=='string'||!value.trim()||value.trim().length>max) fail(400,label+' is required and must be at most '+max+' characters.');
  return value.trim();
}

function details(input={}){
  const name=field(input.company,140), contactName=field(input.name,120,'Contact name');
  const contactEmail=field(input.email,254,'Contact email').toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) fail(400,'Enter a valid contact email.');
  return {name,contactName,contactEmail};
}

router.post('/registration',limit('company-registration',20),async(req,res)=>{
  const {name,contactName,contactEmail}=details(req.body);
  const error=passwordError(req.body.password);
  if(error) fail(400,error);
  if(contactEmail!==ownerEmail && !await User.exists({email:contactEmail})){
    try{await Company.create({tenantId:randomUUID(),name,contactName,contactEmail,status:'Pending',ownerPasswordHash:await bcrypt.hash(req.body.password,10)});}
    catch(e){if(e.code!==11000) throw e;}
  }
  res.status(202).json({message:'If this is a new registration, the request is now pending review. After approval, sign in with your work email and the password you chose. For an existing registration, contact the platform administrator.'});
});

router.use(authMiddleware,roleMiddleware(['Superadmin']));
router.post('/companies',async(req,res)=>{
  const data=details(req.body);
  const company=await mongoose.connection.transaction(async()=>{
    if(data.contactEmail===ownerEmail || await User.exists({email:data.contactEmail}) || await Company.exists({contactEmail:data.contactEmail,status:'Pending'}))
      fail(409,'This email already belongs to an account or a pending company.');
    const row=await Company.create({...data,tenantId:randomUUID(),status:'Pending'});
    await Audit.create({tenantId:platformTenant,userId:req.user._id,action:'company create',details:{companyId:row._id}});
    return row;
  });
  res.status(201).json(company);
});

async function directory(){
  const [companies, admins, counts, staff] = await Promise.all([
    Company.find({tenantId:{$ne:platformTenant}}).select('+ownerPasswordHash').sort({createdAt:-1}).lean(),
    User.find({role:'Admin',disabled:{$ne:true}}).select('tenantId email activationExpires').lean(),
    User.aggregate([
    {$match:{role:{$ne:'Superadmin'},tenantId:{$ne:platformTenant}}},
    {$group:{_id:'$tenantId',total:{$sum:1},
      disabled:{$sum:{$cond:[{$eq:['$disabled',true]},1,0]}},
      admins:{$sum:{$cond:[{$eq:['$role','Admin']},1,0]}},
      hr:{$sum:{$cond:[{$eq:['$role','HR']},1,0]}},
      managers:{$sum:{$cond:[{$eq:['$role','Manager']},1,0]}},
      setup:{$sum:{$cond:[{$and:[{$ne:['$disabled',true]},{$or:[{$eq:['$activationRequired',true]},{$ne:[{$ifNull:['$activationExpires',null]},null]}]}]},1,0]}}}}
  ]),
    require('../models/Employee').aggregate([{$match:{tenantId:{$ne:platformTenant}}},{$group:{_id:'$tenantId',total:{$sum:1}}}])
  ]);
  const employees=new Map(staff.map(s=>[s._id,s.total]));
  const contacts=new Map(companies.map(c=>[c.tenantId,c.contactEmail]));
  const owners=new Map(admins.filter(u=>contacts.get(u.tenantId)===u.email).map(u=>[u.tenantId,u]));
  const byTenant=new Map(counts.map(c=>[c._id,c]));
  return companies.map(c=>{
    const {total=0,disabled=0,setup=0,admins:adminCount=0,hr=0,managers=0}=byTenant.get(c.tenantId) || {};
    const {ownerPasswordHash,...company}=c;
    return {...company,needsOwnerPassword:c.status==='Pending' && !ownerPasswordHash,accounts:total-disabled,userCounts:{total,activated:total-disabled-setup,awaiting:setup,disabled},hasOwner:owners.has(c.tenantId),awaitingSetup:!!owners.get(c.tenantId)?.activationExpires,
      employees:employees.get(c.tenantId) || 0,roles:{Admin:adminCount,HR:hr,Manager:managers}};
  });
}
router.get('/companies',async(_req,res)=>res.json(await directory()));

// Platform actions only. Data inside a company is never shown to the Superadmin.
async function activity(){
  const rows=await Audit.find({tenantId:platformTenant}).sort({createdAt:-1}).limit(500).lean();
  const [users,companies]=await Promise.all([
    User.find({_id:{$in:rows.map(r=>r.userId).filter(Boolean)}}).select('name').lean(),
    Company.find({_id:{$in:rows.map(r=>r.details?.companyId).filter(Boolean)}}).select('name').lean()]);
  const names=new Map([...users,...companies].map(x=>[String(x._id),x.name]));
  return rows.map(r=>({at:r.createdAt,by:names.get(String(r.userId)) || '',action:r.action,company:names.get(String(r.details?.companyId)) || r.details?.name || ''}));
}
router.get('/activity',async(_req,res)=>res.json(await activity()));

router.get('/report/:kind',async(req,res)=>{
  const {kind}=req.params,{format}=req.query;
  if(!['companies','activity'].includes(kind)) fail(404,'Unknown report');
  if(!['xlsx','pdf'].includes(format)) fail(400,'Choose Excel or PDF');
  const day=v=>v?new Date(v).toLocaleDateString('en-CA'):'';
  const column=(name,width,numeric)=>[name,width,numeric];
  const table=kind==='companies' ? {title:'Companies',totals:[5,6,7,8],
    columns:[column('Company',26),column('Status',10),column('Contact',20),column('Email',28),column('Registered',11),column('Users',8,true),column('Active',8,true),column('Disabled',9,true),column('Employees',10,true)],
    rows:(await directory()).map(c=>[c.name,c.status,c.contactName||'',c.contactEmail||'',day(c.createdAt),c.userCounts.total,c.userCounts.activated,c.userCounts.disabled,c.employees])}
  : {title:'Platform activity (latest 500)',columns:[column('Date',11),column('Time',8),column('By',22),column('Action',34),column('Company',30)],
    rows:(await activity()).map(a=>[day(a.at),new Date(a.at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}),a.by,a.action,a.company])};
  res.attachment(`platform-${kind}-${day(new Date())}.${format}`);
  await require('../utils/reportFile')(res,format,[table],'Generated on '+day(new Date()));
});

router.delete('/companies/:id',async(req,res)=>{
  await mongoose.connection.transaction(async()=>{
    const company=await Company.findOne({_id:req.params.id,tenantId:{$ne:platformTenant}});
    if(!company) fail(404,'Company not found');
    if(!['Pending','Rejected'].includes(company.status) || await User.exists({tenantId:company.tenantId}))
      fail(409,'Only unused pending or rejected registrations can be deleted. Suspend and archive an established company.');
    await company.deleteOne();
    await Audit.create({tenantId:platformTenant,userId:req.user._id,action:'company delete registration',details:{companyId:company._id,name:company.name}});
  });
  res.sendStatus(204);
});

router.patch('/companies/:id',async(req,res)=>{
  const {action}=req.body;
  const transitions={approve:['Pending','Active'],reject:['Pending','Rejected'],suspend:['Active','Suspended'],restore:['Suspended','Active'],archive:['Suspended','Archived'],reopen:['Archived','Suspended']};
  const result=await mongoose.connection.transaction(async()=>{
    const company=await Company.findOne({_id:req.params.id,tenantId:{$ne:platformTenant}}).select('+ownerPasswordHash');
    if(!company) fail(404,'Company not found');
    if(action==='rename') company.name=field(req.body.name,140);
    else if(action==='edit'){
      if(company.status==='Pending' || company.status==='Rejected'){
        const data=details(req.body);
        if(data.contactEmail!==company.contactEmail && (data.contactEmail===ownerEmail || await User.exists({email:data.contactEmail}) ||
          await Company.exists({_id:{$ne:company._id},status:'Pending',contactEmail:data.contactEmail}))) fail(409,'This contact email is already in use.');
        if(data.contactEmail!==company.contactEmail) company.ownerPasswordHash=undefined;
        Object.assign(company,data);
      } else company.name=field(req.body.company,140);
    }
    else if(action==='reset-owner' && company.status==='Active'){
      const error=passwordError(req.body.password);
      if(error) fail(400,error);
      const admin=await User.findOne({tenantId:company.tenantId,email:company.contactEmail,role:'Admin',disabled:{$ne:true}});
      if(!admin) fail(409,'No eligible owner account for this action.');
      admin.password=req.body.password;
      admin.activationRequired=false;
      admin.activationExpires=new Date(Date.now()+7*86400000);
      admin.mustChangePassword=true;
      admin.sessionVersion=(admin.sessionVersion || 0)+1;
      await admin.save();
    }else{
      const transition=Object.hasOwn(transitions,action) && transitions[action];
      if(!transition||company.status!==transition[0]) fail(409,'This action is unavailable for the current company status.');
      company.status=transition[1];
      if(action==='approve'){
        if(await User.exists({email:company.contactEmail})) fail(409,'This contact email already has an account.');
        const registered=company.ownerPasswordHash;
        if(!registered){
          const error=passwordError(req.body.password);
          if(error) fail(400,'Set an initial owner password. '+error);
        }
        const admin=new User({tenantId:company.tenantId,email:company.contactEmail,name:company.contactName,
          role:'Admin',modules:roleModules.Admin,password:registered || req.body.password,mustChangePassword:!registered,
          activationExpires:registered?undefined:new Date(Date.now()+7*86400000)});
        // Only the server-created bcrypt hash saved with this registration can be transferred.
        admin.$locals.useRegisteredPasswordHash=Boolean(registered);
        await admin.save();
      }
      if(action==='approve' || action==='reject') company.ownerPasswordHash=undefined;
      if(action==='suspend') await User.updateMany({tenantId:company.tenantId},{$inc:{sessionVersion:1}});
    }
    await company.save();
    await Audit.create({tenantId:platformTenant,userId:req.user._id,action:'company '+action,details:{companyId:company._id}});
    return {status:company.status};
  });
  res.set('Cache-Control','no-store').json(result);
});
module.exports=router;
