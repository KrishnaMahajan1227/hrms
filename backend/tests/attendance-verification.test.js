const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const jpeg = require('jpeg-js');

test('attendance and weekly decisions through the API', {skip:!process.env.TEST_MONGO_URI, timeout:90000}, async t => {
  const url = new URL(process.env.TEST_MONGO_URI);
  const name = 'hr_test_' + randomUUID().replaceAll('-', '');
  url.pathname = '/' + name;
  Object.assign(process.env, {MONGO_URI:url.toString(), TZ:'Asia/Kolkata', APP_TIMEZONE:'Asia/Kolkata',
    JWT_SECRET:randomUUID(), NODE_ENV:'test', SUPERADMIN_INITIAL_PASSWORD:''});
  const app = require('../server');
  const db = require('mongoose');
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => {
    server.close();
    if (db.connection.name===name) await db.connection.dropDatabase();
    await db.disconnect();
  });
  const api = 'http://127.0.0.1:' + server.address().port + '/api';
  await fetch(api + '/ready');
  assert.equal(db.connection.name,name);
  const {users,staff,tenantId} = await require('./megvica-fixture')();
  await db.model('Company').updateOne({tenantId},{$set:{weeklyOffs:[]}});
  const today = require('../utils/timesheetDay').today();
  const admin='meghna', manager='krishna';
  async function call(actor,method,path,body,status=200) {
    const token = require('jsonwebtoken').sign({_id:users[actor].id},process.env.JWT_SECRET);
    const res = await fetch(api+path, {method, headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify(body)});
    const data = await res.json();
    if(status===null) return res.status;
    assert.equal(res.status,status,[method,path,actor,res.status,data?.message||''].join(' '));
    return data;
  }
  const settings='/attendance/verification/settings';
  const start=(actor,action='punch-in',status)=>call(actor,'POST','/attendance/verification/start',{action},status);
  const checkIn=(actor,body={},status)=>call(actor,'POST','/attendance/punch-in',body,status);
  const checkOut=(actor,body={},status)=>call(actor,'POST','/attendance/punch-out',body,status);
  const leave=(actor,extra={})=>call(actor,'POST','/leaves',{employeeId:staff[actor].id,reason:'Test request',
    leaveType:'casual',startDate:today,endDate:today,...extra},201);
  const approve=(row,status)=>call(manager,'PUT','/leaves/'+row._id,{status:'Manager_Approved'},status);
  const calendar='/attendance/me/calendar?from='+today+'&to='+today;
  const employee='kartik';
  const office={name:'Main',latitude:18.52,longitude:73.86,radius:120};
  const policy={revision:0,gps:true,fence:true,selfie:true,accuracy:75,retainDays:7,onExit:true,
    sites:[{...office,name:'Branch',longitude:73.90},office]};
  const selfie=jpeg.encode({width:480,height:480,data:Buffer.alloc(480*480*4,120)},70).data.toString('base64');
  const proof=ticket=>({captureId:ticket.captureId,selfie,position:{latitude:18.5201,longitude:73.86,accuracy:10,timestamp:Date.now()}});

  await t.test('final full-day leave blocks both entry paths and corrections before attendance cron',async()=>{
    const actor='shravni';
    const row=await leave(actor);
    await approve(row);
    assert.equal(await db.model('Attendance').countDocuments({employeeId:staff[actor]._id}),0);
    assert.equal((await call(actor,'GET','/attendance/me/today')).status,'On-Leave');
    assert.equal((await call(actor,'GET',calendar)).today.status,'On-Leave');
    await start(actor,'punch-in',409);
    await checkIn(actor,{method:'web'},409);
    await call(admin,'POST','/attendance/admin/upsert',{employeeId:staff[actor].id,date:today,status:'Present'},409);
    await call(actor,'POST','/workplace/requests',{kind:'Regularisation',reason:'Correct entry',
      clockIn:today+'T00:00:00+05:30',clockOut:new Date().toISOString()},409);
  });

  await t.test('UTC-midnight legacy dates cover the same local day',async()=>{
    const employeeId=staff.shravni._id;
    const utc=new Date(today+'T00:00:00Z');
    await db.model('Leave').updateOne({tenantId,employeeId},{startDate:utc,endDate:utc});
    assert.equal((await call('shravni','GET',calendar)).today.status,'On-Leave');
    await checkIn('shravni',{},409);
  });

  await t.test('concurrent approval and punch cannot both commit',async()=>{
    const row=await leave(manager);
    const results=await Promise.all([checkIn(manager,{},null),
      call(admin,'PUT','/leaves/'+row._id,{status:'Manager_Approved'},null)]);
    assert.deepEqual(results.sort(),[200,409]);
    const employeeId=staff[manager]._id;
    const approved=await db.model('Leave').countDocuments({tenantId,employeeId,status:'Manager_Approved'});
    const punches=await db.model('Attendance').countDocuments({tenantId,employeeId,clockIn:{$ne:null}});
    assert.equal(approved+punches,1);
  });

  await t.test('pending leave allows an unverified punch under the default policy and subsequent approval cannot double-count',async()=>{
    const actor='pradnya';
    const row=await leave(actor);
    assert.equal((await start(actor)).required,false);
    await checkIn(actor);
    await approve(row,409);
    assert.equal((await db.model('Employee').findById(staff[actor]._id)).leaveBalance.casual,staff[actor].leaveBalance.casual);
    await checkOut(actor);
  });

  await t.test('half-day leave still permits work',async()=>{
    await approve(await leave('rohan',{isHalfDay:true,halfDaySession:'First Half'}));
    await checkIn('rohan');
    await checkOut('rohan');
  });

  await t.test('only HR or admin can save a valid version of office settings',async()=>{
    await call(employee,'GET',settings,undefined,403);
    await call(manager,'PUT',settings,policy,403);
    await call(admin,'PUT',settings,{...policy,sites:[]},400);
    await call(admin,'PUT',settings,{...policy,sites:[{...office,latitude:91}]},400);
    assert.equal((await call(admin,'PUT',settings,policy)).revision,1);
    await call(admin,'PUT',settings,policy,409);
  });

  await t.test('GPS age, accuracy, radius, employee identity, photo and action checked server-side',async()=>{
    const ticket=await start(employee);
    assert.equal(ticket.required,true);
    const body=proof(ticket);
    await checkIn(employee,{location:'Main',method:'web'},409);
    await checkIn('sujal',body,409);
    for(const invalid of [{latitude:120},{accuracy:76},{timestamp:Date.now()-100000}])
      await checkIn(employee,{...body,position:{...body.position,...invalid}},400);
    await checkIn(employee,{...body,exemption:'wfh',position:{...body.position,latitude:19}},403);
    await checkIn(employee,{...body,selfie:'bad'},400);
    const row=await checkIn(employee,body);
    assert.ok(row.verifiedUntil);
    assert.equal(row.location,'');
    await checkOut(employee,body,409);
    await checkOut(employee,proof(await start(employee,'punch-out')));
    const path='/attendance/verification/records/'+row._id;
    const saved=await call(employee,'GET',path);
    assert.equal(saved.length,2);
    assert.ok(saved.every(item=>item.site==='Main' && item.distance===11 && item.selfie));
    await call(manager,'GET',path);
    await call(admin,'GET',path);
    await call('sujal','GET',path,undefined,404);
    const separate=randomUUID();
    await db.model('Company').create({tenantId:separate,name:'Independent test firm',status:'Active'});
    await db.model('User').updateOne({_id:users.other._id},{tenantId:separate});
    assert.equal((await call('other','GET',settings)).revision,0);
    await call('other','GET',path,undefined,404);
    assert.doesNotMatch(JSON.stringify(await call(employee,'GET',calendar)),/"(latitude|longitude|selfie|photo)"/);
    await db.model('PunchEvidence').updateMany({attendanceId:row._id},{expiresAt:new Date(0)});
    await call(employee,'GET',path,undefined,404);
  });

  await t.test('approved WFH and on-duty waive only the office radius',async()=>{
    for(const [actor,leaveType] of [['anjali','wfh'],['pranita','on-duty']]){
      await approve(await leave(actor,{leaveType}));
      const ticket=await start(actor);
      assert.equal(ticket.exemption,leaveType);
      const body=proof(ticket);
      body.position.longitude=75;
      await checkIn(actor,{...body,selfie:null},400);
      await checkIn(actor,{...body,position:null},400);
      await checkIn(actor,body);
      const exit=proof(await start(actor,'punch-out'));
      exit.position.longitude=75;
      await checkOut(actor,exit);
    }
  });

  await t.test('expired or superseded captures fail and GPS-only entry can have normal checkout',async()=>{
    const actor='sujal';
    const old=await start(actor);
    await db.model('PunchCapture').updateOne({_id:old.captureId},{expiresAt:new Date(0)});
    await checkIn(actor,proof(old),409);
    const stale=await start(actor);
    await call(admin,'PUT',settings,{...policy,revision:1,onExit:false,selfie:false,fence:false});
    await checkIn(actor,proof(stale),409);
    const data=proof(await start(actor));
    delete data.selfie;
    data.position.longitude=75;
    const row=await checkIn(actor,data);
    assert.equal((await start(actor,'punch-out')).required,false);
    await checkOut(actor);
    const records=await call(actor,'GET','/attendance/verification/records/'+row._id);
    assert.equal(records.length,1);
    assert.equal(records[0].selfie,undefined);
  });

  await t.test('a selfie-only policy needs no GPS, and a changed policy invalidates an old ticket',async()=>{
    await call(admin,'PUT',settings,{...policy,revision:2,gps:false,fence:false});
    // Reset the earlier completed punch in this disposable test database.
    await db.model('Attendance').deleteOne({tenantId,employeeId:staff.pradnya._id});
    const ticket=await start('pradnya');
    assert.equal(ticket.gps,false);
    assert.equal(ticket.selfie,true);
    await checkIn('pradnya',{captureId:ticket.captureId},400);
    const row=await checkIn('pradnya',{captureId:ticket.captureId,selfie});
    const [item]=await call('pradnya','GET','/attendance/verification/records/'+row._id);
    assert.ok(item.selfie);
    assert.equal(item.latitude,undefined);
    const exit=await start('pradnya','punch-out');
    await call(admin,'PUT',settings,{...policy,revision:3,gps:false,fence:false,selfie:false});
    await checkOut('pradnya',{captureId:exit.captureId,selfie},409);
    await checkOut('pradnya');
  });

  await t.test('weekly submissions, withdrawal, rejection, scoped atomic approval and edit locks',async()=>{
    const day={date:today,entries:[{task:'Review',project:'App',start:'09:00',end:'12:00',notes:'Reviewed work'}]};
    const save=(actor,status)=>call(actor,'PUT','/timesheets/day',day,status);
    const Sheet=db.model('Timesheet');
    const submit=async(actor,id,withdraw=false)=>call(actor,'POST','/timesheets/'+id+'/submit',
      {revision:(await Sheet.findById(id)).updatedAt,withdraw});
    const one=(await save(employee))._id, two=(await save('sujal'))._id;
    const ids=[one,two], path='/timesheets/bulk-approve';
    await submit(employee,one);
    await save(employee,409);
    await submit(employee,one,true);
    await save(employee);
    await submit(employee,one);
    await call(manager,'POST',path,{ids},409);
    assert.equal((await Sheet.findById(one)).status,'Pending');
    await submit('sujal',two);
    await call(employee,'POST',path,{ids},403);
    await call(admin,'POST',path,{ids},409);
    await call(manager,'POST',path,{ids:[one,one]},400);
    await call(manager,'POST',path,{ids,revisions:{}},409);
    await call(manager,'POST','/timesheets/bulk-reject',{ids:[one],reason:'Add context'});
    assert.equal((await Sheet.findById(one)).rejectReason,'Add context');
    await save(employee);
    await submit(employee,one);
    const {weeks}=await call(manager,'GET','/workplace/approvals?weeks=1');
    assert.equal(weeks.length,2);
    const revisions=Object.fromEntries(weeks.map(w=>[w._id,w.updatedAt]));
    assert.equal((await call(manager,'POST',path,{ids,revisions})).count,2);
    await call(manager,'POST',path,{ids},409);
    await save(employee,409);
    assert.equal(await Sheet.countDocuments({status:'Approved',_id:{$in:ids}}),2);
  });
});
