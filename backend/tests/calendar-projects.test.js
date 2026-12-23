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
  const dates=async()=>{const x=await db.model('ProjectTask').findById(task._id).lean();
    return [x.startDate,x.dueDate].map(d=>d.toISOString().slice(0,10));};

  await t.test('manager moves the timeline and open tasks follow only when asked',async()=>{
    const later={...project,startDate:'2027-02-08',dueDate:'2027-03-05'};
    await call('krishna','PUT','/projects/'+p._id,{...project,startDate:'2027-02-10'},409);
    assert.deepEqual(await dates(),['2027-02-08','2027-02-12']);
    await call('krishna','PUT','/projects/'+p._id,{...later,shiftTasks:true});
    assert.deepEqual(await dates(),['2027-02-15','2027-02-19']);
    await call('krishna','PUT','/projects/'+p._id,{...later,status:'Completed'},409);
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
