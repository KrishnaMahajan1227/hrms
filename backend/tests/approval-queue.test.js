const test = require('node:test');
const assert = require('node:assert/strict');
const queue = import('../../frontend/src/components/approvalQueue.mjs');
const legacy = async path=>{
  if(path==='/workplace/approvals') throw {response:{status:404}};
  assert.ok(['/workplace/requests','/timesheets/requests','/leaves'].includes(path));
  return ['Pending','HR_Approved','Rejected','Approved'].map(status=>({employeeId:{_id:'other'},status}))
    .concat([{employeeId:'self',status:'Pending'},{employeeId:{_id:'self'},status:'HR_Approved'}]);
};
for(const [role,stages] of Object.entries({Manager:['Pending','HR_Approved'],HR:[],Admin:['Pending','HR_Approved']})){
  test('Older APIs filter self and review stage for '+role,async()=>{
    const {loadApprovals}=await queue;
    const result=await loadApprovals(legacy,{role,employeeId:'self'});
    assert.equal(result.legacy,true);
    assert.deepEqual(result.leaves.map(l=>l.status),stages);
    for (const k of ['sheets','requests'])assert.deepEqual(result[k].map(r=>r.status),['Pending']);
  });
}
test('No fallback on permission or service failures',async()=>{
  const {loadApprovals}=await queue;
  for(const status of [401,403,500]){
    let calls=0;
    await assert.rejects(loadApprovals(async()=>{calls++;throw {response:{status}}},{role:'Manager'}));
    assert.equal(calls,1);
  }
});
test('Combined queue permits reviewers and checks tenant, report scope and leave stage',async t=>{
  const express=require('express');
  const app=express();
  const jwt=require('jsonwebtoken');
  process.env.JWT_SECRET=require('crypto').randomBytes(32).toString('hex');
  const Employee=require('../models/Employee');
  const User=require('../models/User');
  const ids={Employee:'a'.repeat(24),Manager:'b'.repeat(24)};
  const query=v=>({select(){return this},populate(){return this},sort(){return this},lean(){return v}});
  t.mock.method(User,'aggregate',async stages=>{
    const role=Object.keys(ids).find(key=>ids[key]===String(stages[0].$match._id));
    return [{_id:role,role,tenantId:'A',companies:[{status:'Active'}],profiles:[{_id:'self'}]}];
  });
  t.mock.method(Employee,'distinct',async(field,where)=>{
    assert.deepEqual(where,{tenantId:'A',managerUserId:'Manager'});return ['report'];
  });
  for(const name of ['WorkRequest','TimesheetUnlock','Leave']){
    t.mock.method(require('../models/'+name),'find',filter=>{
      assert.equal(filter.tenantId,'A');
      assert.deepEqual(filter.$and,[{employeeId:{$in:['report']}},{employeeId:{$ne:'self'}}]);
      assert.deepEqual(filter.status,name==='Leave'?{$in:['Pending','HR_Approved']}:'Pending');
      return query([{employeeId:'report'}]);
    });
  }
  app.use('/api/workplace',require('../routes/workplace'));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await require('events').once(server,'listening');
  const get=role=>fetch('http://127.0.0.1:'+server.address().port+'/api/workplace/approvals',{headers:{Authorization:'Bearer '+jwt.sign({_id:ids[role]},process.env.JWT_SECRET)}});
  assert.equal((await get('Employee')).status,403);
  const res=await get('Manager');
  assert.equal(res.status,200);
  assert.deepEqual(Object.keys(await res.json()).sort(),['leaves','requests','sheets']);
});
