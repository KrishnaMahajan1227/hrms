const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {indianCalendar} = require('../data/indiaHolidays');

test('Indian calendar: official years, fixed dates and Good Friday elsewhere',()=>{
  for (const year of [2026,2027]) {
    const c=indianCalendar(year);
    assert.ok(c.official);
    assert.equal(new Set(c.items.map(i=>i.date)).size,c.items.length);
    assert.ok(c.items.every(i=>!Number.isNaN(Date.parse(i.date)) && new Date(i.date).toISOString().startsWith(i.date)));
  }
  const day=(y,d)=>indianCalendar(y).items.find(i=>i.date===y+'-'+d)?.name;
  assert.equal(day(2026,'11-08'),'Diwali');
  assert.equal(day(2027,'10-29'),'Diwali');
  assert.equal(day(2027,'08-15'),'Independence Day / Id-e-Milad / Parsi New Year');
  assert.equal(indianCalendar(2030).official,false);
  assert.equal(day(2028,'04-14'),'Ambedkar Jayanti / Good Friday');
  assert.equal(day(2030,'04-19'),'Good Friday');
});

test('holiday marking and manager project control', {skip:!process.env.TEST_MONGO_URI,timeout:90000},async t=>{
  const url=new URL(process.env.TEST_MONGO_URI);
  url.pathname='/hr_test_'+randomUUID().replaceAll('-','');
  Object.assign(process.env,{MONGO_URI:url.toString(),TZ:'Asia/Kolkata',JWT_SECRET:randomUUID(),NODE_ENV:'test',SUPERADMIN_INITIAL_PASSWORD:''});
  const app=require('../server');
  const db=require('mongoose');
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
  const Holiday=db.model('Holiday'), url2='/holidays/indian-calendar';
  const mark=(key,choices,status=200,location='')=>call(key,'PUT',url2,{year:2027,location,choices},status);

  await t.test('viewing adds nothing and only Admin or HR can mark',async()=>{
    const view=await call('meghna','GET',url2+'?year=2027');
    assert.ok(view.items.every(i=>i.choice==='none'));
    assert.equal(await Holiday.countDocuments(),0);
    for(const key of ['krishna','kartik']) {
      await call(key,'GET',url2+'?year=2027',null,403);
      await mark(key,[{date:'2027-01-26',choice:'full'}],403);
    }
  });
  await t.test('full, optional and remove are saved for this company only',async()=>{
    await mark('meghna',[{date:'2027-01-26',choice:'full'},{date:'2027-09-04',choice:'optional'}]);
    const rows=await Holiday.find().sort('date').lean();
    assert.deepEqual(rows.map(h=>[h.tenantId,h.name,h.isOptional,h.date.toLocaleDateString('en-CA')]),
      [[tenantId,'Republic Day',false,'2027-01-26'],[tenantId,'Ganesh Chaturthi',true,'2027-09-04']]);
    assert.equal((await call('kartik','GET','/holidays')).length,2);
    await mark('meghna',[{date:'2027-01-26',choice:'optional'},{date:'2027-09-04',choice:'none'}]);
    assert.deepEqual((await Holiday.find().lean()).map(h=>h.isOptional),[true]);
    await mark('meghna',[{date:'2027-02-02',choice:'full'}],400);
    await mark('meghna',[{date:'2027-01-26',choice:'half'}],400);
  });
  await t.test('a holiday an employee selected cannot be changed, and nothing else in that save',async()=>{
    const holiday=await Holiday.findOne();
    await call('kartik','POST','/workplace/requests',{kind:'Optional holiday',holidayId:holiday.id,reason:'Observance'},201);
    await mark('meghna',[{date:'2027-03-23',choice:'full'},{date:'2027-01-26',choice:'none'}],409);
    assert.equal(await Holiday.countDocuments(),1);
  });

  const project={name:'Portal',description:'',priority:'High',startDate:'2027-02-01',dueDate:'2027-02-26',
    memberIds:[staff.kartik.id],client:'Acme',status:'Active'};
  const p=await call('krishna','POST','/projects',project,201);
  const task=await call('krishna','POST','/projects/'+p._id+'/tasks',{title:'Build',assigneeId:staff.kartik.id,
    startDate:'2027-02-08',dueDate:'2027-02-12'},201);
  const read=async()=>{const d=await call('krishna','GET','/projects');
    return {project:d.projects.find(x=>x._id===p._id),task:d.tasks.find(x=>x._id===task._id)};};

  await t.test('only the project has a timeline; moving it needs no task dates',async()=>{
    assert.equal((await db.model('ProjectTask').findById(task._id).lean()).startDate,undefined);
    await call('krishna','PUT','/projects/'+p._id,{...project,startDate:'2027-02-08',dueDate:'2027-03-05'});
    await call('krishna','PUT','/projects/'+p._id,{...project,startDate:'2027-02-08',dueDate:'2027-03-05',status:'Completed'},409);
  });
  await t.test('progress and status follow timesheet hours and task status',async()=>{
    await call('krishna','PUT','/projects/tasks/'+task._id,{title:'Build',assigneeId:staff.kartik.id,estimatedHours:10});
    const second=await call('krishna','POST','/projects/'+p._id+'/tasks',{title:'Test',assigneeId:staff.kartik.id,estimatedHours:30},201);
    assert.equal((await read()).project.progress,0);
    const today=require('../utils/timesheetDay').today();
    await call('kartik','PUT','/timesheets/day',{date:today,entries:[{taskId:task._id,start:'10:00',end:'15:00',notes:'Built screens'}]});
    let now=await read();
    assert.deepEqual([now.task.status,now.task.progress,now.project.progress],['In Progress',50,13]);
    assert.equal((await call('kartik','GET','/projects/my-tasks')).length,2);
    assert.equal((await call('krishna','GET','/timesheets/assigned')).filter(x=>x.employeeId===staff.kartik.id).length,2);
    await call('kartik','GET','/timesheets/assigned',null,403);
    await call('kartik','PATCH','/projects/tasks/'+task._id+'/status',{status:'Completed'});
    assert.equal((await read()).project.progress,25);
    await call('kartik','PATCH','/projects/tasks/'+second._id+'/status',{status:'Completed'});
    now=await read();
    assert.deepEqual([now.project.status,now.project.progress],['Completed',100]);
    // A project finished automatically still takes new work and reopens.
    const own=await call('kartik','POST','/projects/'+p._id+'/tasks',{title:'Fix'},201);
    assert.equal((await read()).project.status,'Active');
    await call('krishna','DELETE','/projects/tasks/'+own._id);
    assert.equal((await read()).project.status,'Completed');
    await call('kartik','PATCH','/projects/tasks/'+second._id+'/status',{status:'In Progress'});
    assert.equal((await read()).project.status,'Active');
  });
  await t.test('delivery manager runs all projects; an owner can hand a project over',async()=>{
    const User=db.model('User');
    await User.updateOne({_id:users.pranita._id},{role:'Manager'});
    const body={...project,startDate:'2027-02-08',dueDate:'2027-03-05'};
    await call('pranita','PUT','/projects/'+p._id,body,403);
    assert.equal((await call('pranita','GET','/projects')).projects.length,0);
    await User.updateOne({_id:users.pranita._id},{duty:'Delivery manager'});
    assert.equal((await call('pranita','GET','/projects')).projects[0].canManage,true);
    await call('pranita','PUT','/projects/'+p._id,{...body,client:'Acme India'});
    await User.updateOne({_id:users.pranita._id},{duty:''});
    assert.ok((await call('krishna','GET','/projects/managers')).some(m=>m._id===users.pranita.id));
    await call('krishna','PUT','/projects/'+p._id,{...body,ownerUserId:users.kartik.id},400);
    await call('krishna','PUT','/projects/'+p._id,{...body,ownerUserId:users.pranita.id});
    await call('krishna','PUT','/projects/'+p._id,body,403);
    await call('pranita','PUT','/projects/'+p._id,body);
  });
});
