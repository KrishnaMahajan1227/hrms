const test=require('node:test'),assert=require('node:assert/strict');
const {canManage,canWork,weekOf,validateEntries,upsertTaskEntry}=require('../utils/projectRules');
const {breakDuration,netHours}=require('../utils/workTime');
test('project manager ownership and individual work scope',()=>{
 assert(canManage({role:'Admin',_id:'admin'},{ownerUserId:'m'}));
 assert(canManage({role:'Manager',_id:'m'},{ownerUserId:'m'}));
 assert(!canManage({role:'Manager',_id:'other'},{ownerUserId:'m'}));
 assert(!canManage({role:'Employee',_id:'m'},{ownerUserId:'m'}));
 assert(!canManage({role:'HR',_id:'m'},{ownerUserId:'m'}));
 assert(canWork({employeeId:'e'},{assigneeId:'e'}));
 assert(!canWork({employeeId:'other'},{assigneeId:'e'}));
 assert(!canWork({employeeId:null},{assigneeId:null}));
});
test('work date maps to Monday and rejects impossible dates',()=>{
 const a=weekOf('2026-12-16');assert.equal(a.day,2);assert.equal(a.weekStart.getDay(),1);assert.equal(a.weekStart.getDate(),14);
 assert.equal(weekOf('2026-12-20').day,6);
 for(const bad of ['2026-02-30','2026-13-01','bad'])assert.throws(()=>weekOf(bad),{status:400});
});
test('same task/day updates one timesheet row, preserves unrelated rows',()=>{
 const a={day:1,taskId:'a',projectId:'p',hours:2,notes:'initial'},b={day:1,taskId:'b',hours:3};
 const edited=upsertTaskEntry([a,b],{...a,hours:4,notes:'revised'});
 assert.equal(edited.entries.length,2);assert.equal(edited.totalHours,7);assert.equal(edited.entries[0].notes,'revised');assert.equal(a.hours,2);
 const next=upsertTaskEntry(edited.entries,{...a,day:2,hours:1});assert.equal(next.entries.length,3);assert.equal(next.totalHours,8);
});
test('duplicate task rows and invalid day totals are rejected',()=>{
 assert.throws(()=>validateEntries([{day:0,taskId:'a',hours:1},{day:0,taskId:'a',hours:2}]),/once per day/);
 assert.throws(()=>validateEntries([{day:0,hours:20},{day:0,hours:5}]),/24/);
 assert.throws(()=>validateEntries([{day:7,hours:1}]),{status:400});
 assert.throws(()=>validateEntries([{day:0,hours:-1}]),{status:400});
 assert.equal(validateEntries([{day:0,hours:8},{day:1,hours:8}]),16);
});
test('break accounting subtracts overlapping breaks once, clips corrected punches',()=>{
 const start='2026-12-16T09:00:00Z',end='2026-12-16T17:00:00Z';
 const breaks=[{start:'2026-12-16T12:00:00Z',end:'2026-12-16T13:00:00Z'},{start:'2026-12-16T12:30:00Z',end:'2026-12-16T13:30:00Z'}];
 assert.equal(breakDuration(breaks,start,end),90);assert.equal(netHours(start,end,breaks),6.5);
 assert.equal(breakDuration([{start:'2026-12-16T16:30:00Z'}],start,end),30);
 assert.equal(netHours(start,end,[]),8);
});
test('restored shared password policy matches original validation',async()=>{
 const {passwordError}=await import('../utils/password.mjs');
 assert.equal(passwordError('A long password with spaces'),'');
 assert(passwordError('short'));
 assert(passwordError('😀'.repeat(19)));
 assert.equal(passwordError('😀'.repeat(18)),'');
});

// The same API and transaction setup as the calendar/project integration tests.
test('task reassignment across projects and timesheets', {skip:!process.env.TEST_MONGO_URI,timeout:90000}, async t=>{
  const {randomUUID}=require('node:crypto');
  const url=new URL(process.env.TEST_MONGO_URI);
  url.pathname='/hr_test_'+randomUUID().replaceAll('-','');
  Object.assign(process.env,{MONGO_URI:url.toString(),TZ:'Asia/Kolkata',JWT_SECRET:randomUUID(),NODE_ENV:'test',SUPERADMIN_INITIAL_PASSWORD:''});
  const app=require('../server'), db=require('mongoose');
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(async()=>{
    server.close();
    if(db.connection.name===url.pathname.slice(1))await db.connection.dropDatabase();
    await db.disconnect();
  });
  const root='http://127.0.0.1:'+server.address().port+'/api';
  assert.equal((await fetch(root+'/ready')).status,200);
  const {users,staff,tenantId}=await require('./megvica-fixture')();
  async function call(key,method,path,body,status=200) {
    const token=require('jsonwebtoken').sign({_id:users[key].id},process.env.JWT_SECRET,{expiresIn:300});
    const res=await fetch(root+path,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:body?JSON.stringify(body):undefined});
    const data=await res.json();
    assert.equal(res.status,status,method+' '+path+' '+(data?.message||''));
    return data;
  }
  const a=staff.kartik.id, b=staff.sujal.id, c=staff.pradnya.id;
  const User=db.model('User'), Task=db.model('ProjectTask'), Sheet=db.model('Timesheet');
  const project=(name,memberIds)=>call('krishna','POST','/projects',{name,startDate:'2026-01-01',dueDate:'2027-12-31',memberIds},201);
  const one=await project('Alpha',[a,b,c,staff.rohan.id]), two=await project('Beta',[a,b]);
  const add=(p,title,parentId)=>call('krishna','POST','/projects/'+p._id+'/tasks',{title,parentId,assigneeId:a,estimatedHours:10},201);
  const x=await add(one,'Main'), y=await add(one,'Child',x._id), z=await add(two,'Review'), done=await add(two,'Finished');
  await call('kartik','POST','/projects/tasks/'+x._id+'/comments',{text:'Ready for handover'});
  await call('kartik','PATCH','/projects/tasks/'+z._id+'/status',{status:'In Review'});
  await call('kartik','PATCH','/projects/tasks/'+done._id+'/status',{status:'Completed'});
  const date=require('../utils/timesheetDay').today(), first={taskId:x._id,start:'09:00',end:'11:00',notes:'Start'};
  await call('kartik','PUT','/timesheets/day',{date,entries:[first]});
  const monday=weekOf(date).weekStart;
  const approved=await Sheet.create({tenantId,employeeId:a,status:'Approved',totalHours:1,weekStart:new Date(+monday-7*86400000),
    entries:[{taskId:x._id,projectId:one._id,project:one.name,task:x.title,start:'10:00',end:'11:00',hours:1,billedHours:1,day:0}]});
  const snapshot=()=>Sheet.find({tenantId,employeeId:a}).sort({weekStart:1}).lean();
  const before=await snapshot();
  const move=(key,rows,target=b,code=200)=>call(key,'PATCH','/projects/tasks/reassign',
    {tasks:rows.map(r=>({taskId:r._id,from:r.assigneeId})),assigneeId:target},code);
  const get=(user,path)=>call(user,'GET',path);
  const assigned=async who=>(await get(who,'/projects/my-tasks')).map(r=>r._id).sort();
  await t.test('role, owner, active account, project membership and stale selections checked before any change',async()=>{
    await User.updateOne({_id:users.pranita.id},{role:'Manager'});
    await User.updateOne({_id:users.rohan.id},{disabled:true});
    await move('kartik',[x],b,403);
    await move('pranita',[x],b,403);
    await move('krishna',[x],staff.rohan.id,400);
    await move('krishna',[x,z],c,400);
    await move('krishna',[x,done],b,409);
    await Task.updateOne({_id:z._id},{$set:{archived:true}});
    await move('krishna',[x,z],b,409);
    await Task.updateOne({_id:z._id},{$set:{archived:false}});
    await db.model('Project').updateOne({_id:two._id},{$set:{archived:true}});
    await move('krishna',[x,z],b,409);
    await db.model('Project').updateOne({_id:two._id},{$set:{archived:false}});
    await User.updateOne({_id:users.other.id},{tenantId:randomUUID()});
    await move('other',[x],b,404);
    await move('krishna',[x,x],b,400);
    await move('krishna',[x],a,400);
    await move('krishna',[x,{...z,assigneeId:c}],b,409);
    await move('krishna',[],b,400);
    await move('krishna',[x,{...y,_id:String(new db.Types.ObjectId())}],b,404);
    assert.deepEqual(await assigned('sujal'),[]);
    assert.equal(await db.model('AuditLog').countDocuments({tenantId,action:'reassigned project task'}),0);
  });
  await t.test('selected work changes hands without copying time, reopening work or transferring unselected children',async()=>{
    const r=await move('krishna',[x,z]);
    assert.equal(r.count,2);
    assert.deepEqual(await assigned('kartik'),[done._id,y._id].sort());
    assert.deepEqual(await assigned('sujal'),[x._id,z._id].sort());
    assert.deepEqual(await snapshot(),before);
    assert.equal(await Sheet.countDocuments({tenantId,employeeId:b}),0);
    const data=await get('krishna','/projects'), task=data.tasks.find(t=>t._id===x._id);
    assert.deepEqual([task.actualHours,task.approvedHours,task.progress,task.status],[3,1,30,'In Progress']);
    assert.equal(task.comments[0].text,'Ready for handover');
    assert.equal(data.tasks.find(t=>t._id===z._id).status,'In Review');
    assert.equal(data.tasks.find(t=>t._id===y._id).parentId,x._id);
    assert.equal((await get('krishna','/timesheets/assigned')).find(t=>t._id===x._id).employeeId,b);
    assert.ok((await get('sujal','/workplace/notifications')).some(r=>r.id==='task-'+x._id));
    assert.ok(!(await get('kartik','/workplace/overview')).tasks.some(t=>t._id===x._id));
    const events=await get('sujal','/projects/tasks/'+x._id+'/history');
    const change=events.find(e=>e.action==='reassigned project task');
    assert.deepEqual([change.details.previousAssignee,change.details.assigneeId,change.userId._id],[a,b,users.krishna.id]);
    await move('krishna',[x,z],c,409);
  });
  await t.test('only the new owner adds time, and hours and billing remain attributed to their authors',async()=>{
    await call('kartik','PUT','/projects/tasks/'+x._id+'/worklog',{date,start:'15:00',end:'16:00'},403);
    await call('kartik','PATCH','/projects/tasks/'+x._id+'/status',{status:'Completed'},403);
    await call('kartik','PUT','/timesheets/day',{date,entries:[{...first,end:'12:00'}]},403);
    await call('kartik','PUT','/timesheets/day',{date,entries:[first,{...first,start:'13:00',end:'14:00'}]},403);
    const sheet=await call('kartik','PUT','/timesheets/day',{date,entries:[first,{task:'Other work',start:'13:00',end:'14:00'}]});
    assert.equal(sheet.totalHours,3);
    const next=await call('sujal','PUT','/projects/tasks/'+x._id+'/worklog',{date,start:'11:00',end:'12:00'});
    assert.equal(next.totalHours,1);
    const data=await get('krishna','/projects'), task=data.tasks.find(t=>t._id===x._id);
    assert.deepEqual([task.actualHours,task.approvedHours,task.progress],[4,1,40]);
    const hours=d=>d.projects.find(p=>p._id===one._id).loggedByEmployee;
    assert.deepEqual(Object.fromEntries(hours(data).map(e=>[e.employeeId,e.hours])),{[a]:3,[b]:1});
    assert.deepEqual(hours(await get('kartik','/projects')).map(e=>e.hours),[3]);
    assert.deepEqual(hours(await get('sujal','/projects')).map(e=>e.hours),[1]);
    const billing=await get('krishna','/projects/'+one._id+'/hours');
    assert.equal(billing.find(r=>r.sheetId===approved.id).billedHours,1);
    assert.equal(billing.filter(r=>r.name===staff.kartik.name).length,2);
  });
  await t.test('single selection and legacy edits use the same assignment checks and audit trail',async()=>{
    await move('krishna',[y],b);
    await call('krishna','PUT','/projects/tasks/'+y._id,{title:'New title',assigneeId:c,previousAssignee:a},409);
    await call('krishna','PUT','/projects/tasks/'+y._id,{title:'New title',assigneeId:c,previousAssignee:b,parentId:x._id});
    assert.equal(String((await Task.findById(y._id)).assigneeId),c);
    assert.equal((await get('krishna','/projects/tasks/'+y._id+'/history')).filter(e=>e.action==='reassigned project task').length,2);
    await call('krishna','PUT','/projects/tasks/'+done._id,{title:'Finished',assigneeId:b},409);
  });
  await t.test('two simultaneous transfers cannot both replace the same owner',async()=>{
    const race=await add(one,'Concurrent request');
    await User.updateOne({_id:users.pranita.id},{duty:'Delivery manager'});
    const results=await Promise.all([b,c].map(async target=>{
      const token=require('jsonwebtoken').sign({_id:target===b ? users.krishna.id : users.pranita.id},process.env.JWT_SECRET,{expiresIn:300});
      const res=await fetch(root+'/projects/tasks/reassign',{method:'PATCH',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify({assigneeId:target,tasks:[{taskId:race._id,from:a}]})});
      return res.status;
    }));
    assert.deepEqual(results.sort(),[200,409]);
  });
});
