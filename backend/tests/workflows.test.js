// Uses a unique temporary database on the specified test replica set.
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const path = require('node:path');
const mongoose = require('mongoose');
const User = require('../models/User');
const { roleModules } = require('../utils/workforce');

test('HR workflows and specialist assignments', { skip: !process.env.TEST_MONGO_URI, timeout: 120000 }, async t => {
  const uri = new URL(process.env.TEST_MONGO_URI);
  uri.pathname = '/hr_test_' + randomUUID().replaceAll('-', '');
  await mongoose.connect(uri.toString());
  const tenantId = 'Acceptance';
  const password = randomUUID();
  const initialPlatformPassword=randomUUID();
  await User.create({ name:'Administrator', email:'admin@example.test', tenantId, password, role:'Admin', modules:roleModules.Admin });
  const port = process.env.TEST_PORT || '5099';
  const child = spawn(process.execPath, ['server.js'], { cwd:path.join(__dirname, '..'), env: {
    ...process.env, SUPERADMIN_INITIAL_PASSWORD:initialPlatformPassword, NODE_ENV:'test', MONGO_URI:uri.toString(), JWT_SECRET:randomUUID(), PORT:port,
  }, stdio:'ignore' });
  t.after(async () => {
    child.kill();
    try { await mongoose.connection.dropDatabase(); } finally { await mongoose.disconnect(); }
  });
  const root = 'http://127.0.0.1:' + port + '/api';
  for (let attempt=0; attempt<100; attempt++) {
    if ((await fetch(root).catch(() => null))?.ok) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  const call = async (token, method, route, body, expected = 200) => {
    const response = await fetch(root + route, { method,
      headers: { 'Content-Type':'application/json', ...(token && {Authorization:'Bearer ' + token}) }, body:JSON.stringify(body) });
    const raw = await response.text();
    assert.equal(response.status, expected, method + ' ' + route + ' ' + (response.ok ? '' : raw));
    return raw && JSON.parse(raw);
  };
  const login = async (email, pass) => (await call(null,'POST','/auth/login',{email,password:pass})).token;
  const changeInitial=async(email,currentPassword,password)=>{
    const token=await login(email,currentPassword);
    assert.equal((await call(token,'GET','/auth/me')).user.mustChangePassword,true);
    await call(token,'GET','/employees',undefined,403);
    await call(token,'POST','/auth/password',{currentPassword,password},204);
    await call(token,'GET','/auth/me',undefined,401);
  };
  const admin = await login('admin@example.test',password);
  const create = async (name, role, managerUserId) => {
    const email = name + '@example.test';
    const {employee, temporaryPassword} = await call(admin,'POST','/employees',{ name,email,designation:'Engineer',department:'Engineering',location:'Pune'},201);
    await call(admin,'PUT','/workplace/directory/' + employee._id,{role,managerUserId,disabled:false},204);
    const personal=randomUUID();
    await changeInitial(email,temporaryPassword,personal);
    return { id:employee._id, userId:employee.userId, token:await login(email,personal), email, password:personal };
  };
  const hr = await create('People','HR');
  const manager = await create('Supervisor','Manager');
  const employee = await create('Developer','Employee',manager.userId);
  const other = await create('Other','Employee');
  const future = new Date(); future.setDate(future.getDate()+15);
  while ([0,6].includes(future.getDay())) future.setDate(future.getDate()+1);
  const day = future.toLocaleDateString('en-CA');
  await t.test('draft, reject, revise, approve and lock a weekly timesheet', async () => {
    const body = { weekStart:day, entries:[{day:0,hours:4,project:'Platform',task:'Review'}], status:'Draft' };
    const sheet = await call(employee.token,'POST','/timesheets/upsert',body);
    assert.equal(sheet.status,'Draft');
    const route = '/timesheets/' + sheet._id + '/status';
    await call(employee.token,'POST','/timesheets/upsert',{...body,status:'Pending'});
    await call(manager.token,'PUT',route,{status:'Rejected',rejectReason:'Please add project hours'});
    await call(employee.token,'POST','/timesheets/upsert',{...body,status:'Pending'});
    await call(manager.token,'PUT',route,{status:'Approved'});
    await call(employee.token,'POST','/timesheets/upsert',body,409);
    await call(other.token,'POST','/timesheets/upsert',body);
    assert.equal((await call(manager.token,'GET','/timesheets')).length,1);
  });
  await t.test('HR and manager leave decisions charge exactly once', async () => {
    const row = await call(employee.token,'POST','/leaves',{employeeId:employee.id,startDate:day,endDate:day,reason:'Vacation',leaveType:'casual'},201);
    await call(hr.token,'PUT','/leaves/'+row._id,{status:'HR_Approved'});
    await call(manager.token,'PUT','/leaves/'+row._id,{status:'Manager_Approved'});
    await call(manager.token,'PUT','/leaves/'+row._id,{status:'Manager_Approved'},409);
    assert.equal((await call(employee.token,'GET','/leaves/balance'))[0].casual,9);
  });
  await t.test('regularisation rejection and corrected punches', async () => {
    const end = new Date(Date.now()-86400000);
    const form = {kind:'Regularisation',reason:'Missed punch',clockIn:new Date(+end-8*3600000),clockOut:end};
    const row = await call(employee.token,'POST','/workplace/requests',form,201);
    await call(manager.token,'PUT','/workplace/requests/'+row._id,{status:'Rejected',decisionNote:'Confirm end time'});
    const next = await call(employee.token,'POST','/workplace/requests',form,201);
    await call(manager.token,'PUT','/workplace/requests/'+next._id,{status:'Approved'});
    assert.equal((await call(employee.token,'GET','/attendance'))[0].hoursWorked,8);
    await call(other.token,'POST','/workplace/requests',form,201);
    assert.equal((await call(manager.token,'GET','/workplace/requests')).length,2);
  });
  await t.test('optional holiday approval creates personal paid attendance', async () => {
    future.setDate(future.getDate()+7);
    const holiday = await call(hr.token,'POST','/holidays',{name:'Optional day',date:future.toLocaleDateString('en-CA'),isOptional:true,location:'Pune'},201);
    const row = await call(employee.token,'POST','/workplace/requests',{kind:'Optional holiday',holidayId:holiday._id,reason:'Observance'},201);
    await call(hr.token,'PUT','/workplace/requests/'+row._id,{status:'Approved'});
    assert((await call(employee.token,'GET','/attendance')).some(r => r.notes==='Optional holiday' && r.status==='On-Leave'));
    await call(hr.token,'PUT','/holidays/'+holiday._id,{isOptional:false},409);
    await call(hr.token,'DELETE','/holidays/'+holiday._id,undefined,409);
    await call(hr.token,'PUT','/holidays/'+holiday._id,{name:'Optional observance'});
    assert.equal((await call(employee.token,'GET','/leaves/balance'))[0].casual,9);
    const adjust={leaveType:'sick',previous:7,remaining:9.5,reason:'Opening allocation'};
    await call(hr.token,'PUT','/leaves/balance/'+employee.id,adjust,204);
    await call(hr.token,'PUT','/leaves/balance/'+employee.id,adjust,409);
  });
  await t.test('targeted notices, scheduled reminders and removal', async () => {
    const form = {title:'Submit hours',body:'Complete your Friday timesheet',kind:'Reminder',audience:'Employee'};
    const post = await call(hr.token,'POST','/workplace/bulletins',form,201);
    await call(hr.token,'POST','/workplace/bulletins',{...form,publishAt:future},201);
    assert.equal((await call(employee.token,'GET','/workplace/bulletins')).length,1);
    assert.equal((await call(manager.token,'GET','/workplace/bulletins')).length,0);
    await call(hr.token,'DELETE','/workplace/bulletins/'+post._id,undefined,204);
    assert.equal((await call(employee.token,'GET','/workplace/overview')).updates.length,0);
  });
  await t.test('overlapping submissions, half days, rejection reasons and closed periods', async () => {
    const next = new Date(future); next.setDate(next.getDate()+7);
    const date = next.toLocaleDateString('en-CA');
    const halfDay = { employeeId:employee.id, startDate:date, endDate:date, reason:'Personal appointment',
      isHalfDay:true, halfDaySession:'First Half', leaveType:'casual' };
    const statuses = await Promise.all([1,2].map(async () => (await fetch(root+'/leaves',{method:'POST',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+employee.token},body:JSON.stringify(halfDay)})).status));
    assert.deepEqual(statuses.sort(),[201,409]);
    const row = (await call(employee.token,'GET','/leaves')).find(r => r.reason===halfDay.reason);
    assert.equal(row.chargedDays,0.5);
    await call(hr.token,'PUT','/leaves/'+row._id,{status:'Rejected',decisionNote:'Please select an available day'});
    assert.equal((await call(employee.token,'GET','/leaves')).find(r=>r._id===row._id).decisionNote,'Please select an available day');
    const holiday = await call(hr.token,'POST','/holidays',{name:'Floating day',date,isOptional:true},201);
    await call(employee.token,'POST','/workplace/requests',{kind:'Optional holiday',holidayId:holiday._id,reason:'Observance'},201);
    await call(employee.token,'POST','/leaves',halfDay,409);
    const cycle = await call(admin,'POST','/payroll/cycles/open',{year:next.getFullYear(),month:next.getMonth()+1},201);
    await call(admin,'POST','/payroll/cycles/'+cycle.cycle._id+'/close',{});
    await call(hr.token,'POST','/attendance/admin/upsert',{employeeId:employee.id,date,status:'Present'},409);
  });
  await t.test('payroll preserves reviewed adjustments through rebuild, close, compute and retry', async () => {
    const month = new Date(future); month.setMonth(month.getMonth()+2, 1);
    const opened = await call(hr.token,'POST','/payroll/cycles/open',{year:month.getFullYear(),month:month.getMonth()+1},201);
    const cycle = opened.cycle._id;
    const summary = await call(hr.token,'GET','/payroll/cycles/'+cycle+'/summary');
    const line = summary.lines.find(row=>row.employeeId._id===employee.id);
    const amounts={earnings:[{code:'BASIC',label:'Basic',amount:21000.75}],deductions:[{code:'TDS',label:'TDS',amount:1000.25}],notes:'Verified adjustment'};
    await call(hr.token,'PUT','/payroll/lines/'+line._id,amounts);
    await call(hr.token,'POST','/payroll/cycles/'+cycle+'/rebuild',{});
    await call(hr.token,'POST','/payroll/cycles/'+cycle+'/close',{});
    await call(hr.token,'PUT','/payroll/lines/'+line._id,amounts,409);
    const first=await call(hr.token,'POST','/payroll/run/'+cycle+'/compute',{});
    const retry=await call(hr.token,'POST','/payroll/run/'+cycle+'/compute',{});
    assert.equal(first.run._id,retry.run._id);
    const slips=await call(hr.token,'GET','/payroll/run/'+first.run._id+'/payslips');
    const slip=slips.find(row=>(row.employeeId?._id || row.employeeId)===employee.id);
    assert.equal(slip.netPay,20000.50);
    assert.equal(slip.earnings.gross,21000.75);
  });
  await t.test('dedicated recruiting, payroll and IT work assignments',async () => {
    const delegate = async (name,duty) => {
      const person = await create(name,'Employee');
      await call(admin,'PUT','/workplace/directory/'+person.id,{role:'Employee',disabled:false,duty},204);
      return login(person.email,person.password);
    };
    const recruiter = await delegate('Hiring','Recruiter');
    const it = await delegate('Helpdesk','IT operations');
    const finance = await delegate('Finance','Payroll specialist');
    const form = { name:'New Colleague', email:'hire@example.test' };
    const candidate = await call(recruiter,'POST','/candidates',form,201);
    await call(recruiter,'PUT','/candidates/'+candidate._id+'/stage',{stage:'Hired'},409);
    const hireForm = {...form,candidateId:candidate._id};
    const hired = await call(recruiter,'POST','/onboarding/hire',hireForm,201);
    const hirePassword=randomUUID();
    await changeInitial(form.email,hired.temporaryPassword,hirePassword);
    const staffLogin = await login(form.email,hirePassword);
    assert.equal((await call(staffLogin,'GET','/employees/me'))._id,hired.employee._id);
    const repeated = await call(recruiter,'POST','/onboarding/hire',hireForm,201);
    assert.equal(repeated.temporaryPassword,null);
    assert.equal((await call(hr.token,'GET','/onboarding?employeeId='+hired.employee._id)).length,4);
    assert.equal((await call(staffLogin,'GET','/onboarding')).length,1);
    const queue = await call(it,'GET','/onboarding');
    assert.equal(queue.length,2);
    await call(it,'PUT','/onboarding/'+queue[0]._id+'/status',{status:'Done'});
    await call(recruiter,'GET','/payroll/cycles',undefined,403);
    await call(it,'GET','/candidates',undefined,403);
    await call(finance,'GET','/payroll/cycles');
    await call(finance,'GET','/workplace/directory',undefined,403);
  });
  await t.test('review cycle, self assessment, manager assessment, calibration and close',async () => {
    const cycle = await call(hr.token,'POST','/performance/admin/cycles',{name:'Annual review',periodStart:'2026-01-01',periodEnd:'2026-12-31'},201);
    const path='/performance/admin/cycles/'+cycle._id;
    const members={employeeIds:[employee.id,other.id]};
    assert.equal((await call(hr.token,'POST',path+'/generate',members)).created,2);
    assert.equal((await call(hr.token,'POST',path+'/generate',members)).created,0);
    await call(hr.token,'PUT',path+'/open',{});
    const review=(await call(employee.token,'GET','/performance/me/reviews'))[0];
    assert.equal((await call(manager.token,'GET','/performance/manager/reviews')).length,1);
    const rating={ratings:[{key:'quality',score:4}],comments:'Delivered the release'};
    await call(manager.token,'PUT','/performance/manager/reviews/'+review._id+'/submit',rating,409);
    await call(employee.token,'PUT','/performance/me/reviews/'+review._id+'/self',rating);
    await call(manager.token,'PUT','/performance/manager/reviews/'+review._id+'/submit',rating);
    await call(hr.token,'PUT',path+'/calibrate',{});
    await call(hr.token,'PUT','/performance/admin/reviews/'+review._id+'/finalize',{finalRating:4,notes:'Reviewed'});
    await call(hr.token,'PUT',path+'/close',{});
    await call(employee.token,'PUT','/performance/me/reviews/'+review._id+'/self',rating,409);
  });
  const specialists = {};
  await t.test('four core roles and ten assignable duties have scoped permissions', async () => {
    const assignments = await call(admin,'GET','/workplace/profiles');
    assert.equal(assignments.length,10);
    for (const {name,role} of assignments) {
      const person = await create('Duty'+name.replaceAll(' ',''),role);
      await call(admin,'PUT','/workplace/directory/'+person.id,{role,disabled:false,duty:name},204);
      person.token = await login(person.email,person.password);
      specialists[name] = person;
      const session = await call(person.token,'GET','/auth/me');
      assert.equal(session.user.duty,name);
      assert.equal(session.user.role,role);
    }
    const summary = await call(specialists.Executive.token,'GET','/operations/insights');
    assert(summary.teams.some(group=>group._id==='Engineering' && group.count>0));
    assert.deepEqual(Object.keys(summary.teams[0]).sort(),['_id','count']);
    await call(specialists.Executive.token,'GET','/operations/audit',undefined,403);
    await call(specialists['Internal auditor'].token,'GET','/payroll/cycles',undefined,403);
    await call(employee.token,'GET','/operations/insights',undefined,403);
    const announcement = {title:'Expense review',body:'Review pending claims',kind:'Reminder',audience:'Finance controller'};
    await call(hr.token,'POST','/workplace/bulletins',announcement,201);
    assert((await call(specialists['Finance controller'].token,'GET','/workplace/overview')).updates.some(row=>row.title===announcement.title));
    assert(!(await call(employee.token,'GET','/workplace/overview')).updates.some(row=>row.title===announcement.title));
  });

  const cases = '/operations/cases';
  await t.test('department queues route requests, protect notes and record each decision once', async () => {
    for (const [category,handler] of [['Facilities','Facilities coordinator'],['Security request','Security officer'],['IT support','IT operations'],['Payroll enquiry','Payroll specialist'],['HR enquiry',null]]) {
      const owner = handler ? specialists[handler].token : hr.token;
      const form = {category,subject:category+' request',description:'Please review the assigned request.'};
      const row = await call(employee.token,'POST',cases,form,201);
      const route = cases+'/'+row._id;
      assert((await call(owner,'GET',cases+'?view=queue')).items.some(item=>item._id===row._id));
      assert(!(await call(other.token,'GET',cases+'?view=queue')).items.some(item=>item._id===row._id));
      await call(other.token,'PUT',route,{status:'In progress'},409);
      await call(owner,'PUT',route,{status:'In progress'},204);
      await call(employee.token,'PUT',route,{status:'Withdrawn'},409);
      await call(owner,'PUT',route,{status:'Resolved'},400);
      await call(owner,'PUT',route,{status:'Resolved',note:'Completed as requested.'},204);
      await call(owner,'PUT',route,{status:'Resolved',note:'Retry'},409);
      const resolved = (await call(employee.token,'GET',cases)).items.find(item=>item._id===row._id);
      assert.equal(resolved.status,'Resolved');
      assert.equal(resolved.events.length,3);
    }
  });

  await t.test('expense routing, manager scope, reimbursement, rejection, return and withdrawal', async () => {
    const finance=specialists['Finance controller'].token;
    const lead=specialists['Team lead'];
    const delivery=specialists['Delivery manager'];
    const engineer=await create('Claimant','Employee',lead.userId);
    const form={category:'Expense claim',subject:'Client visit',description:'Local travel',amount:'247.65',spentOn:'2025-01-06'};
    const submit=async () => cases+'/'+(await call(engineer.token,'POST',cases,form,201))._id;
    await call(engineer.token,'POST',cases,{...form,amount:'-1'},400);
    const keyed={...form,requestKey:randomUUID()};
    const copies=await Promise.all([1,2].map(()=>call(engineer.token,'POST',cases,keyed,201)));
    assert.equal(copies[0]._id,copies[1]._id);
    await call(engineer.token,'POST',cases,{...keyed,amount:'3.00'},409);
    await call(engineer.token,'PUT',cases+'/'+copies[0]._id,{status:'Withdrawn'},204);
    const paid=await submit();
    assert(!(await call(delivery.token,'GET',cases+'?view=queue')).items.some(row=>paid.endsWith(row._id)));
    await call(delivery.token,'PUT',paid,{status:'Approved'},409);
    await call(engineer.token,'PUT',paid,{status:'Approved'},409);
    await call(finance,'PUT',paid,{status:'Reimbursed',note:'R-42'},409);
    assert((await call(lead.token,'GET','/workplace/overview')).serviceActions > 0);
    await call(lead.token,'PUT',paid,{status:'Approved'},204);
    assert((await call(finance,'GET','/workplace/overview')).serviceActions > 0);
    assert((await call(finance,'GET',cases+'?view=queue')).items.some(row=>paid.endsWith(row._id) && row.amountPaise===24765));
    await call(finance,'PUT',paid,{status:'Reimbursed',note:'R-42'},204);
    await call(finance,'PUT',paid,{status:'Reimbursed',note:'Retry'},409);
    assert.equal((await call(finance,'GET','/workplace/overview')).serviceActions,0);
    const returned=await submit();
    await call(lead.token,'PUT',returned,{status:'Approved'},204);
    await call(finance,'PUT',returned,{status:'Returned',note:'Receipt unreadable'},204);
    const rejected=await submit();
    await call(lead.token,'PUT',rejected,{status:'Rejected',note:'Outside policy'},204);
    const cancelled=await submit();
    await call(engineer.token,'PUT',cancelled,{status:'Withdrawn'},204);
    const ledger=await call(specialists['Internal auditor'].token,'GET','/operations/audit');
    assert(ledger.items.some(row=>row.action==='expense claim · reimbursed'));
    assert(ledger.items.every(row=>!('details' in row)));
  });

  await t.test('withdrawn leave and attendance requests preserve balances and allow resubmission', async () => {
    const person=await create('Withdrawer','Employee',manager.userId);
    const form={employeeId:person.id,startDate:'2037-01-05',endDate:'2037-01-05',reason:'Time off',leaveType:'casual'};
    const row=await call(person.token,'POST','/leaves',form,201);
    await call(other.token,'POST','/leaves/'+row._id+'/withdraw',{},409);
    await call(person.token,'POST','/leaves/'+row._id+'/withdraw',{});
    await call(hr.token,'PUT','/leaves/'+row._id,{status:'HR_Approved'},409);
    await call(person.token,'POST','/leaves',form,201);
    assert.equal((await call(person.token,'GET','/leaves/balance'))[0].casual,10);
    const clockOut=new Date(Date.now()-48*3600000);
    const req={kind:'Regularisation',reason:'Missing punch',clockOut,clockIn:new Date(+clockOut-7*3600000)};
    const correction=await call(person.token,'POST','/workplace/requests',req,201);
    await call(person.token,'POST','/workplace/requests/'+correction._id+'/withdraw',{});
    await call(manager.token,'PUT','/workplace/requests/'+correction._id,{status:'Approved'},409);
    await call(person.token,'POST','/workplace/requests',req,201);
  });

  await t.test('cross-functional exit clearance preserves history and revokes the departing account', async () => {
    const lead=specialists['Delivery manager'];
    const person=await create('Departing','Employee',lead.userId);
    const form={employeeId:person.id,lastDay:'2025-12-01'};
    const row=await call(hr.token,'POST','/exits',form,201);
    const route='/exits/'+row._id;
    await call(hr.token,'POST','/exits',form,409);
    await call(admin,'PUT',route,{action:'complete'},409);
    assert(!(await call(other.token,'GET','/exits')).items.some(item=>item._id===row._id));
    const body={action:'clear',step:'Project handover',note:'Recorded handover'};
    await call(person.token,'PUT',route,body,403);
    await call(manager.token,'PUT',route,body,403);
    const people=[['Project handover',lead.token],['Equipment return',specialists['IT operations'].token],
      ['Access review',specialists['Security officer'].token],['Workplace clearance',specialists['Facilities coordinator'].token],
      ['Final settlement',specialists['Finance controller'].token],['HR documents',hr.token]];
    for (const [step,token] of people) await call(token,'PUT',route,{action:'clear',step,note:step+' verified'},204);
    const view=(await call(specialists['Security officer'].token,'GET','/exits')).items.find(item=>item._id===row._id);
    assert(!view.steps.find(step=>step.name==='Final settlement').note);
    const afterExit=await call(hr.token,'POST','/payroll/cycles/open',{year:2037,month:2},201);
    await call(admin,'PUT',route,{action:'complete'},204);
    await call(hr.token,'POST','/payroll/cycles/'+afterExit.cycle._id+'/rebuild',{});
    const summary=await call(hr.token,'GET','/payroll/cycles/'+afterExit.cycle._id+'/summary');
    assert(!summary.lines.some(line=>line.employeeId?._id===person.id));
    await call(person.token,'GET','/auth/me',undefined,401);
    assert.equal((await call(admin,'GET','/exits')).items.find(item=>item._id===row._id).status,'Completed');
  });
  await t.test('platform bootstrap, company approvals, account activation and tenant isolation',async()=>{
    const owner=require('../utils/platform').ownerEmail;
    let platform=await login(owner,initialPlatformPassword);
    await call(platform,'GET','/platform/companies',undefined,403);
    const privatePass=randomUUID();
    await call(platform,'POST','/auth/password',{currentPassword:initialPlatformPassword,password:privatePass},204);
    await call(platform,'GET','/auth/me',undefined,401);
    platform=await login(owner,privatePass);
    await call(platform,'GET','/employees',undefined,403);
    await call(admin,'GET','/platform/companies',undefined,403);
    const draft={company:'Test registration',name:'Test contact',email:'draft@unit.example'};
    await call(admin,'POST','/platform/companies',draft,403);
    await call(platform,'POST','/platform/companies',{...draft,email:'bad'},400);
    const created=await call(platform,'POST','/platform/companies',draft,201);
    const draftRoute='/platform/companies/'+created._id;
    await call(platform,'POST','/platform/companies',draft,409);
    await call(platform,'PATCH',draftRoute,{action:'edit',...draft,company:'Renamed',name:'Contact Two',email:'two@unit.example'});
    const revised=(await call(platform,'GET','/platform/companies')).find(c=>c._id===created._id);
    assert.equal(revised.contactEmail,'two@unit.example');
    assert.deepEqual(revised.userCounts,{total:0,activated:0,awaiting:0,disabled:0});
    await call(admin,'DELETE',draftRoute,undefined,403);
    await call(platform,'DELETE',draftRoute,undefined,204);
    await call(platform,'DELETE',draftRoute,undefined,404);
    const contact='owner@second.example';
    const credentials={email:contact,password:randomUUID()};
    const registration={company:'Second Company',name:'Workspace owner',...credentials};
    await call(null,'POST','/platform/registration',{...registration,password:'short'},400);
    await call(null,'POST','/platform/registration',registration,202);
    const otherPassword=randomUUID();
    await call(null,'POST','/platform/registration',{...registration,password:otherPassword},202);
    await call(null,'POST','/auth/login',credentials,403);
    await call(null,'POST','/auth/login',{email:contact,password:otherPassword},401);
    const matches=(await call(platform,'GET','/platform/companies')).filter(c=>c.contactEmail===contact);
    assert.equal(matches.length,1);
    assert.equal(matches[0].ownerPasswordHash,undefined);
    const route='/platform/companies/'+matches[0]._id;
    const approval=await call(platform,'PATCH',route,{action:'approve'});
    assert.deepEqual(approval,{status:'Active'});
    const counts=async()=>(await call(platform,'GET','/platform/companies')).find(c=>c.contactEmail===contact).userCounts;
    await call(platform,'DELETE',route,undefined,409);
    await call(null,'POST','/auth/register',credentials,410);
    assert.deepEqual(await counts(),{total:1,activated:1,awaiting:0,disabled:0});
    const second=await login(' '+contact.toUpperCase()+' ',credentials.password);
    assert.equal((await call(second,'GET','/auth/me')).user.role,'Admin');
    assert.equal((await call(second,'GET','/employees')).length,0);
    await call(second,'GET','/employees/'+employee.id,undefined,404);
    await call(second,'GET','/platform/companies',undefined,403);
    const newPerson=await call(second,'POST','/employees',{email:'staff@second.example',name:'Staff',department:'Software',location:'Pune',designation:'Engineer'},201);
    await call(admin,'GET','/employees/'+newPerson.employee._id,undefined,404);
    const staffPass=randomUUID();
    await changeInitial('staff@second.example',newPerson.temporaryPassword,staffPass);
    assert.deepEqual(await counts(),{total:2,activated:2,awaiting:0,disabled:0});
    const staff=await login('staff@second.example',staffPass);
    assert.equal((await call(staff,'GET','/auth/me')).user.role,'Employee');
    await call(staff,'GET','/platform/companies',undefined,403);
    await call(platform,'PATCH',route,{action:'rename',name:'Second Company Ltd'});
    await call(platform,'PATCH',route,{action:'suspend'});
    await call(second,'GET','/auth/me',undefined,401);
    await call(null,'POST','/auth/login',{email:contact,password:credentials.password},401);
    await call(platform,'PATCH',route,{action:'archive'});
    await call(platform,'PATCH',route,{action:'reopen'});
    await call(platform,'PATCH',route,{action:'restore'});
    await call(staff,'GET','/auth/me',undefined,401);
    const restored=await login(contact,credentials.password);
    await call(restored,'PUT','/workplace/directory/'+newPerson.employee._id,{role:'Employee',disabled:true},204);
    assert.deepEqual(await counts(),{total:2,activated:1,awaiting:0,disabled:1});
    const initial=randomUUID();
    await call(platform,'PATCH',route,{action:'reset-owner',password:initial});
    await call(restored,'GET','/auth/me',undefined,401);
    await call(null,'POST','/auth/login',{email:contact,password:credentials.password},401);
    const unicodePassword='मेरी टीम सुरक्षित है';
    await changeInitial(contact,initial,unicodePassword);
    await login(contact,unicodePassword);
    await call(null,'POST','/platform/registration',{...registration,email:'rejected@second.example'},202);
    const pending=(await call(platform,'GET','/platform/companies')).find(c=>c.contactEmail==='rejected@second.example');
    await call(platform,'PATCH','/platform/companies/'+pending._id,{action:'reject'});
    await call(platform,'PATCH','/platform/companies/'+pending._id,{action:'approve'},409);
  });
  await t.test('expired setup codes, employee reissue and existing administrator recovery',async()=>{
    const email='restore-admin@recovery.example',temporary=randomUUID(),personal=randomUUID();
    await User.create({email,password:temporary,tenantId:'Recovery',role:'Admin',name:'Recovery admin',modules:roleModules.Admin,
      activationRequired:true,activationExpires:new Date(Date.now()-60000)});
    const expired=await call(null,'POST','/auth/login',{email,password:temporary},401);
    assert.match(expired.message,/expired/);
    await call(null,'POST','/auth/register',{email,code:temporary,password:personal},410);
    const reset=require('node:child_process').spawnSync(process.execPath,['scripts/provision-admin.js','--reset-password'],{
      cwd:path.join(__dirname,'..'),env:{...process.env,MONGO_URI:uri.toString(),ADMIN_EMAIL:email,ADMIN_TENANT:'Recovery',ADMIN_NAME:'Recovery admin',ADMIN_PASSWORD:personal}});
    assert.equal(reset.status,0);
    await login(email,personal);
    const staffEmail='reset-staff@recovery.example';
    const row=await call(admin,'POST','/employees',{name:'Reset Staff',email:staffEmail,designation:'Engineer',department:'Tech',location:'Pune'},201);
    const oldPassword=randomUUID();
    await changeInitial(staffEmail,row.temporaryPassword,oldPassword);
    const oldToken=await login(staffEmail,oldPassword);
    const next=await call(admin,'POST','/workplace/directory/'+row.employee._id+'/reset-password',{});
    await call(oldToken,'GET','/auth/me',undefined,401);
    await call(null,'POST','/auth/login',{email:staffEmail,password:oldPassword},401);
    const newPassword='é'.repeat(36);
    await changeInitial(staffEmail,next.temporaryPassword,newPassword);
    await login(staffEmail,newPassword);
    await call(null,'POST','/auth/login',{email:staffEmail,password:newPassword+'x'},401);
  });
  await t.test('department-linked employee choices respect existing records and company boundaries',async()=>{
    const route='/employees/placement-options',org='/org-structure';
    await call(employee.token,'GET',route,undefined,403);
    const defaults=await call(admin,'GET',route);
    assert(defaults.departments.find(d=>d.name==='Engineering').designations.includes('Software Engineer'));
    const dept=await call(admin,'POST',org+'/departments',{name:'Field Services'},201);
    const title=await call(admin,'POST',org+'/designations',{name:'Field Specialist',departmentId:dept._id},201);
    const password=randomUUID();
    await User.create({name:'Other admin',email:'placement@other.example',tenantId:'Other directory',role:'Admin',modules:roleModules.Admin,password});
    const otherAdmin=await login('placement@other.example',password);
    await call(otherAdmin,'POST',org+'/departments',{name:dept.name},201);
    await call(otherAdmin,'POST',org+'/designations',{name:title.name,departmentId:dept._id},400);
    const body={name:'Field worker',email:'placement@field.example',department:'Engineering',designation:title.name,location:'Remote'};
    await call(admin,'POST','/employees',body,400);
    const {employee:worker}=await call(admin,'POST','/employees',{...body,department:dept.name},201);
    await call(admin,'PUT','/employees/'+worker._id,body,400);
    const options=await call(admin,'GET',route);
    assert(options.departments.find(d=>d.name===dept.name).designations.includes(title.name));
    assert(!options.departments.find(d=>d.name==='Engineering').designations.includes(title.name));
    assert(!(await call(otherAdmin,'GET',route)).departments.some(d=>d.designations.includes(title.name)));
    await call(admin,'DELETE',org+'/departments/'+dept._id,undefined,409);
  });
  await t.test('password change, role access, account suspension and logout',async () => {
    await call(employee.token,'GET','/workplace/directory',undefined,403);
    const pass = randomUUID();
    await call(employee.token,'POST','/auth/password',{currentPassword:employee.password,password:pass},204);
    await call(employee.token,'GET','/auth/me',undefined,401);
    const token = await login(employee.email,pass);
    await call(token,'POST','/auth/logout',{},204);
    await call(token,'GET','/auth/me',undefined,401);
    await call(admin,'PUT','/workplace/directory/'+other.id,{role:'Employee',disabled:true},204);
    await call(other.token,'GET','/auth/me',undefined,401);
  });
});
