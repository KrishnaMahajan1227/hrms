const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {resolveWeeklyOffs,validWeeklyOffs} = require('../utils/weeklyOff');

test('weekly off defaults and validation',()=>{
  assert.deepEqual(resolveWeeklyOffs({name:'Megvica Global Ventures Pvt Ltd'}),[0]);
  assert.deepEqual(resolveWeeklyOffs({name:'Another company'}),[0,6]);
  assert.deepEqual(resolveWeeklyOffs({name:'Megvica',weeklyOffs:[0,6]}),[0,6]);
  assert.deepEqual(resolveWeeklyOffs({name:'Always open',weeklyOffs:[]}),[]);
  assert.ok(validWeeklyOffs([0]));
  for(const bad of [[7],[-1],[0,0],['0'],[0,1,2,3,4,5,6],null]) assert.equal(validWeeklyOffs(bad),false);
});

test('company working week and project/task deletion', {skip:!process.env.TEST_MONGO_URI,timeout:90000},async t=>{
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
  const {markDaily}=require('../controllers/attendanceController');
  const [Project,Task,Sheet,Audit,Company,Attendance]=
    ['Project','ProjectTask','Timesheet','AuditLog','Company','Attendance'].map(n=>db.model(n));
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(async()=>{
    server.close();
    if(db.connection.name===url.pathname.slice(1)) await db.connection.dropDatabase();
    await db.disconnect();
  });
  const root='http://127.0.0.1:'+server.address().port+'/api';
  const call=async(key,method,path,body,status=200)=>{
    const token=require('jsonwebtoken').sign({_id:users[key].id},process.env.JWT_SECRET,{expiresIn:300});
    const res=await fetch(root+path,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:body?JSON.stringify(body):undefined});
    const data=await res.json();
    assert.equal(res.status,status,method+' '+path+' '+(data?.message||''));
    return data;
  };
  assert.equal((await fetch(root+'/ready')).status,200);
  const {users,staff,tenantId}=await require('./megvica-fixture')();
  const outsiderTenant=randomUUID();
  await Company.create({tenantId:outsiderTenant,name:'Unrelated Ltd',status:'Active'});
  users.outsider=await db.model('User').create({tenantId:outsiderTenant,email:'boss@unrelated.test',role:'Admin',name:'Outsider',password:randomUUID()});
  const week='/org-structure/working-week';

  await t.test('only company Admin or HR can change their own working week',async()=>{
    assert.deepEqual((await call('meghna','GET',week)).weeklyOffs,[0]);
    assert.deepEqual((await call('outsider','GET',week)).weeklyOffs,[0,6]);
    for(const key of ['krishna','kartik']) await call(key,'PUT',week,{weeklyOffs:[0]},403);
    await call('meghna','PUT',week,{weeklyOffs:[0,1,2,3,4,5,6]},400);
    await call('outsider','PUT',week,{weeklyOffs:[5],tenantId},200);
    assert.deepEqual((await call('meghna','GET',week)).weeklyOffs,[0]);
    assert.deepEqual((await call('outsider','GET',week)).weeklyOffs,[5]);
  });
  const apply=(key,p)=>call(key,'POST','/projects/megvica/apply',{confirm:true,revision:p.revision});
  const preview=key=>call(key,'GET','/projects/megvica/preview');
  await t.test('Megvica plan and leave count Saturdays; a saved choice wins',async()=>{
    const six=await preview('krishna');
    assert.ok(six.days.includes('2026-12-26') && !six.days.includes('2026-12-27'));
    await call('meghna','PUT',week,{weeklyOffs:[6,0]});
    assert.ok(!(await preview('krishna')).days.includes('2026-12-26'));
    await call('meghna','PUT',week,{weeklyOffs:[0]});
    const leave=await call('kartik','POST','/leaves',{employeeId:staff.kartik.id,startDate:'2027-03-05',endDate:'2027-03-08',
      reason:'Trip',leaveType:'casual'},201);
    assert.equal(leave.chargedDays,3);
    assert.deepEqual((await call('kartik','GET','/attendance/me/calendar?from=2027-03-01&to=2027-03-31')).weeklyOffs,[0]);
  });
  await t.test('auto absence follows each company and payroll counts its working days',async()=>{
    await markDaily(new Date('2026-12-12T12:00:00+05:30'));
    assert.ok(await Attendance.countDocuments({tenantId})>0);
    await Attendance.deleteMany({});
    await markDaily(new Date('2026-12-13T12:00:00+05:30'));
    assert.equal(await Attendance.countDocuments({tenantId}),0);
    const {cycle}=await call('meghna','POST','/payroll/cycles/open',{month:2,year:2027},201);
    const {rows}=await call('meghna','GET','/payroll/cycles/'+cycle._id+'/summary');
    assert.ok(rows.length && rows.every(r=>r.workingDays===24));
  });

  let data;
  await apply('krishna',await preview('krishna'));
  const load=async()=>{data=await call('krishna','GET','/projects');return data;};
  await load();
  const crm=data.projects.find(p=>p.name==='Worklane CRM'), web=data.projects.find(p=>p.name!=='Worklane CRM');
  const kartikTask=data.tasks.find(x=>x.projectId===web._id && x.assigneeId._id===staff.kartik.id);
  const [sheet]=(await call('kartik','GET','/timesheets?weekStart=2026-12-14'));
  await Sheet.updateOne({_id:sheet._id,'entries.day':1},{$set:{'entries.$.hours':4,totalHours:4}});

  await t.test('employees, outsiders and non-owner managers cannot delete',async()=>{
    for(const path of ['/projects/'+web._id,'/projects/tasks/'+kartikTask._id]){
      await call('kartik','DELETE',path,null,403);
      await call('outsider','DELETE',path,null,404);
    }
    await db.model('User').updateOne({_id:users.pranita._id},{role:'Manager'});
    await call('pranita','DELETE','/projects/'+web._id,null,403);
    await call('pranita','DELETE','/projects/tasks/'+kartikTask._id,null,403);
    await db.model('User').updateOne({_id:users.pranita._id},{role:'Employee'});
    assert.equal(await Project.countDocuments(),2);
  });
  await t.test('task delete removes subtasks and empty rows but keeps recorded hours',async()=>{
    const child=await call('krishna','POST','/projects/'+web._id+'/tasks',{title:'Child',assigneeId:staff.kartik.id,
      startDate:'2026-12-14',dueDate:'2026-12-18',parentId:kartikTask._id},201);
    const linkedHours=async()=>(await Sheet.find({'entries.taskId':kartikTask._id}).lean())
      .flatMap(s=>s.entries.filter(e=>String(e.taskId)===kartikTask._id)).reduce((a,e)=>a+e.hours,0);
    const recorded=await linkedHours();
    const out=await call('meghna','DELETE','/projects/tasks/'+kartikTask._id);
    assert.deepEqual([out.tasks,out.loggedHours],[2,recorded]);
    assert.equal(await Task.countDocuments({_id:{$in:[kartikTask._id,child._id]}}),0);
    assert.equal(await linkedHours(),recorded);
    const kept=(await call('kartik','GET','/timesheets?weekStart=2026-12-14'))[0];
    await Sheet.updateOne({_id:kept._id},{status:'Rejected'},{timestamps:false}); // returned weeks can be edited
    const saved=await call('kartik','POST','/timesheets/upsert',{weekStart:'2026-12-14',entries:kept.entries,status:'Draft'});
    assert.equal(saved.totalHours,kept.entries.reduce((a,e)=>a+e.hours,0));
  });
  await t.test('Admin can edit any project; a disabled member does not block editing',async()=>{
    await db.model('User').updateOne({_id:users.rohan._id},{disabled:true});
    const body={name:'Renamed CRM',description:crm.description,priority:'High',startDate:crm.startDate.slice(0,10),
      dueDate:crm.dueDate.slice(0,10),memberIds:crm.memberIds.map(m=>m._id),ownerUserId:users.krishna.id};
    await call('meghna','PUT','/projects/'+crm._id,body);
    await db.model('User').updateOne({_id:users.rohan._id},{disabled:false});
  });
  await t.test('project delete clears tasks; deleting both imports allows a fresh import',async()=>{
    await call('krishna','DELETE','/projects/'+crm._id);
    assert.equal(await Task.countDocuments({projectId:crm._id}),0);
    assert.equal((await preview('krishna')).applied,true);
    const total=async()=>(await Sheet.find().lean()).flatMap(s=>s.entries).reduce((a,e)=>a+e.hours,0);
    const before=await total();
    await call('meghna','DELETE','/projects/'+web._id);
    assert.equal(await Project.countDocuments(),0);
    assert.equal(await Task.countDocuments(),0);
    const left=await Sheet.find().lean();
    assert.equal(await total(),before);
    assert.ok(left.flatMap(s=>s.entries).every(e=>e.hours>0));
    assert.equal(await Audit.countDocuments({tenantId,action:'deleted project'}),2);
    const again=await preview('krishna');
    assert.equal(again.applied,false);
    await apply('krishna',again);
    assert.equal(await Project.countDocuments(),2);
    assert.equal(await Audit.countDocuments({action:'imported Megvica projects'}),1);
    assert.equal(await Audit.countDocuments({action:'replaced Megvica import record'}),1);
  });
});
