const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {assignments,websiteDays,milestones} = require('../imports/megvicaPlan');

test('Worklane V6 assignments and eight editable review prompts per intern',()=>{
  assert.deepEqual(assignments.map(a=>a.key+'/'+a.branch),[
    'kartik/leads','sujal/projects','shravni/dashboard','pradnya/sales',
    'rohan/followups','pranita/tasks','anjali/reports'
  ]);
  assert.deepEqual(websiteDays.map(d=>Number(d.slice(-2))),[12,14,15,16,17,18,21,22]);
  for(const a of assignments){
    assert.equal(a.notes.length,8);
    const days=Array.from({length:20},(_,i)=>String(i+1));
    const tasks=milestones(a,days);
    assert.deepEqual(tasks.flatMap(t=>t.plannedDates),days);
    assert.ok(tasks.every(t=>t.description.includes('feature/'+a.branch) && !t.description.includes('undefined')));
  }
});

test('website estimates fit the 10-7 office day',()=>{
  const {maxDayHours,websiteHours}=require('../imports/megvicaHours');
  for(let p=0;p<7;p++) for(let d=0;d<8;d++){
    const h=websiteHours(p,d);
    assert.ok(h.hours<=maxDayHours && h.billedHours>0 && h.billedHours<h.hours);
  }
});

test('Megvica preview, ownership and atomic setup', {skip:!process.env.TEST_MONGO_URI,timeout:90000},async t=>{
  const url=new URL(process.env.TEST_MONGO_URI);
  url.pathname='/hr_test_'+randomUUID().replaceAll('-','');
  process.env.MONGO_URI=url.toString();
  process.env.TZ='Asia/Kolkata';
  process.env.JWT_SECRET=randomUUID();
  process.env.NODE_ENV='test';
  process.env.SUPERADMIN_INITIAL_PASSWORD='';
  const app=require('../server');
  const db=require('mongoose');
  const {weekOf}=require('../utils/projectRules');
  const [Project,Task,Sheet,Audit,User,Employee,Holiday,Leave,Company]=
    ['Project','ProjectTask','Timesheet','AuditLog','User','Employee','Holiday','Leave','Company'].map(n=>db.model(n));
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(async()=>{
    server.close();
    if(db.connection.name===url.pathname.slice(1)) await db.connection.dropDatabase();
    await db.disconnect();
  });
  const root='http://127.0.0.1:'+server.address().port+'/api';
  const call=async(key,path,body,status=200)=>{
    const token=key && require('jsonwebtoken').sign({_id:users[key].id},process.env.JWT_SECRET,{expiresIn:300});
    const res=await fetch(root+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',
      ...(token?{Authorization:'Bearer '+token}:{})},body:body ? JSON.stringify(body) : undefined});
    const data=await res.json();
    assert.equal(res.status,status,path+' '+(data?.message||''));
    return data;
  };
  await call(null,'/ready');
  const {users,staff,tenantId}=await require('./megvica-fixture')();
  const preview='/projects/megvica/preview',apply='/projects/megvica/apply';
  const confirm=p=>({revision:p.revision,confirm:true});
  const accounts=()=>Promise.all([User.find().sort('_id').select('+password').lean(),Employee.find().sort('_id').lean()]);
  await t.test('only the intended company actors may preview or confirm',async()=>{
    await call(null,preview,null,401);
    for(const key of ['other','platform','kartik']) {
      await call(key,preview,null,403);
      await call(key,apply,{confirm:true,revision:'invalid'},403);
    }
    await call('krishna',apply,{},400);
    const original=await Company.findOne({tenantId});
    await Company.updateOne({tenantId},{name:'Other company'});
    await call('krishna',preview,null,403);
    await Company.updateOne({tenantId},{name:original.name});
    await Employee.updateOne({_id:staff.anjali._id},{managerUserId:null});
    await call('krishna',preview,null,409);
    await Employee.updateOne({_id:staff.anjali._id},{managerUserId:users.krishna._id});
    await User.updateOne({_id:users.rohan._id},{disabled:true});
    await call('meghna',preview,null,409);
    await User.updateOne({_id:users.rohan._id},{disabled:false});
    await User.updateOne({_id:users.anjali._id},{tenantId:'different'});
    await call('meghna',preview,null,409);
    await User.updateOne({_id:users.anjali._id},{tenantId});
    const conflict=await Project.create({tenantId,name:'Worklane CRM',ownerUserId:users.krishna._id,startDate:new Date(),dueDate:new Date()});
    await call('krishna',preview,null,409);
    await conflict.deleteOne();
  });
  await t.test('preview has no writes, 21 weekly drafts, 56 prompts and 20 working days',async()=>{
    const p=await call('krishna',preview);
    assert.deepEqual([p.rows,p.sheets,p.team.length,p.crmTasks,p.days.length,p.days[0],p.days.at(-1)],[56,21,7,28,20,'2026-12-23','2027-01-14']);
    assert.equal(JSON.stringify(p).includes('@'),false);
    assert.equal(await Project.countDocuments(),0);
    assert.equal(await Sheet.countDocuments(),0);
    await call('meghna',apply,confirm(p),409);
    await Holiday.create({tenantId,date:new Date('2026-12-25T00:00:00+05:30'),name:'Closure',location:'Pune'});
    await call('krishna',apply,confirm(p),409);
    assert.equal(await Project.countDocuments(),0);
  });
  const initial=[];
  for (const [i,status] of ['Draft','Approved','Pending','Rejected'].entries()) {
    const employeeId=staff[assignments[i].key]._id;
    initial.push(await Sheet.create({tenantId,employeeId,weekStart:weekOf('2026-12-14').weekStart,status,
      totalHours:3,entries:[{day:1,hours:3,notes:'Existing records'}]}));
  }
  const beforeSheets=await Sheet.find().sort('_id').lean();
  await Leave.create({tenantId,employeeId:staff.anjali._id,startDate:new Date('2026-12-21T00:00:00+05:30'),
    endDate:new Date('2026-12-21T00:00:00+05:30'),status:'Manager_Approved',leaveType:'casual',reason:'Test'});
  await User.updateOne({_id:users.rohan._id},{activationExpires:new Date(0)});
  const p=await call('meghna',preview);
  assert.deepEqual([p.preserved.length,p.skipped.length,p.sheets,p.rows,p.days.at(-1)],[4,1,17,35,'2027-01-15']);
  assert.deepEqual(p.expired,['Test rohan']);
  const before=await accounts();
  await t.test('failure after task creation rolls back projects, tasks, drafts and receipt',async()=>{
    const original=Sheet.insertMany;
    Sheet.insertMany=async()=>{throw Object.assign(new Error('Simulated conflict'),{status:409});};
    try {await call('meghna',apply,confirm(p),409);} finally {Sheet.insertMany=original;}
    assert.equal(await Project.countDocuments(),0);
    assert.equal(await Task.countDocuments(),0);
    assert.equal(await Audit.countDocuments({action:'imported Megvica projects'}),0);
    assert.deepEqual(await Sheet.find().sort('_id').lean(),beforeSheets);
  });
  await t.test('concurrent confirmations write once and preserve all account and week records',async()=>{
    const [one,two]=await Promise.all([call('meghna',apply,confirm(p)),call('meghna',apply,confirm(p))]);
    assert.equal(one.crmId,two.crmId);
    assert.equal((await call('krishna',preview)).applied,true);
    assert.equal(await Project.countDocuments(),2);
    assert.equal(await Task.countDocuments(),35);
    assert.equal(await Sheet.countDocuments(),21);
    assert.equal(await Audit.countDocuments({action:'imported Megvica projects'}),1);
    assert.equal(await db.model('Attendance').countDocuments(),0);
    const originals=initial.map(s=>s._id);
    assert.deepEqual(await Sheet.find({_id:{$in:originals}}).sort('_id').lean(),beforeSheets);
    assert.deepEqual(await accounts(),before);
    const created=await Sheet.find({_id:{$nin:originals}}).lean();
    assert.ok(created.every(s=>s.totalHours>0&&s.entries.every(e=>e.hours<=49/6&&e.billedHours<e.hours&&String(e.projectId)===one.websiteId)));
    assert.equal(created.flatMap(s=>s.entries).length,35);
    assert.ok(created.every(s=>s.weekStart.toLocaleDateString('en-CA')!=='2026-12-21'||s.entries.every(e=>e.day<=1)));
  });
  await t.test('manager and Admin see both projects, interns see only their tasks and no old overdue alerts',async()=>{
    for(const who of ['meghna','krishna']){
      const data=await call(who,'/projects');
      assert.ok(data.canImportMegvica);
      assert.equal(data.tasks.length,35);
      assert.ok(data.projects.every(project=>project.ownerUserId._id===users.krishna.id&&project.canManage&&project.memberIds.length===7));
    }
    for(const key of ['kartik','shravni','pranita','pradnya','sujal','anjali']){
      const d=await call(key,'/projects');
      assert.equal(d.tasks.length,5);
      assert.ok(d.tasks.every(task=>task.assigneeId._id===staff[key].id));
      assert.ok(d.tasks.filter(task=>!task.historyOnly).every(task=>task.estimatedHours===40&&task.actualHours===0));
      assert.equal(d.canImportMegvica,false);
      assert.equal((await call(key,'/projects/my-tasks')).flatMap(t=>t.plannedDates||[]).length,20);
      assert.equal((await call(key,'/workplace/notifications')).filter(i=>i.title===d.tasks.find(t=>t.historyOnly).title).length,0);
    }
    assert.equal((await call('krishna','/timesheets?weekStart=2026-12-21')).length,7);
  });
  await t.test('employee can edit notes, save actual hours and submit once, repeated setup leaves edits alone',async()=>{
    const [s]=await call('kartik','/timesheets?weekStart=2026-12-21');
    const [task]=await Task.find({assigneeId:staff.kartik._id,plannedDates:'2026-12-23'});
    const upsert='/timesheets/upsert';
    const original={weekStart:'2026-12-21',revision:s.updatedAt,entries:s.entries};
    await call('kartik',upsert,{...original,entries:[{taskId:task.id,day:1,hours:1}]},400);
    await call('pranita',upsert,{weekStart:'2026-12-21',entries:[{taskId:task.id,day:2,hours:1}]},403);
    const entries=s.entries.map(row=>({...row,hours:2,billedHours:2,notes:'Verified'}));
    if(new Date()>=new Date('2026-12-23T00:00:00+05:30')) entries.push({taskId:task.id,day:2,hours:3,notes:'Tested login'});
    const draft=await call('kartik',upsert,{...original,entries,status:'Draft'});
    assert.equal(draft.totalHours,entries.length===3?7:4);
    const pending=await call('kartik',upsert,{...original,entries,revision:draft.updatedAt,status:'Pending'});
    assert.equal(pending.status,'Pending');
    await call('meghna',apply,confirm(p));
    const saved=await Sheet.findById(s._id);
    assert.equal(saved.status,'Pending');
    assert.equal(saved.entries[0].notes,'Verified');
    assert.equal(saved.totalHours,draft.totalHours);
    assert.equal(await Task.countDocuments(),35);
  });
});
