const test = require('node:test');
const assert = require('node:assert/strict');
// Isolated rules test: mock database modules, leaving the actual reporting utility under test.
const Module = require('node:module');
const originalLoad = Module._load;
const id = n => String(n).padStart(24,'0');
const users = [{_id:id(1),tenantId:'a',name:'Manager',role:'Manager'}, {_id:id(2),tenantId:'a',name:'HR',role:'HR'}, {_id:id(3),tenantId:'b',name:'Other',role:'Manager'}, {_id:id(4),tenantId:'a',name:'Disabled',role:'Manager',disabled:true},{_id:id(5),tenantId:'a',name:'Staff',role:'Employee'}, {_id:id(6),tenantId:'a',name:'Director',role:'Manager'}];
const employees = [{tenantId:'a',userId:id(1),designation:'Engineering Manager',managerUserId:id(6)}, {tenantId:'a',userId:id(2),designation:'HR Executive'}, {tenantId:'b',userId:id(3),designation:'Director'}, {tenantId:'a',userId:id(4),designation:'Project Manager'}, {tenantId:'a',userId:id(5),designation:'Developer'}, {tenantId:'a',userId:id(6),designation:'Director'}];
const query = data=>({select(){return this},session(){return this},lean(){return Promise.resolve(data)},then(resolve,reject){return Promise.resolve(data).then(resolve,reject)}});
Module._load=function(name,parent,...rest){
  if(parent?.filename===require.resolve('../utils/reporting')) {
    if(name==='../models/User')return {find:q=>query(users.filter(u=>u.tenantId===q.tenantId && q.role.$in.includes(u.role) && !u.disabled))};
    if(name==='../models/Employee')return {find:q=>query(employees.filter(e=>e.tenantId===q.tenantId && q.userId.$in.includes(e.userId))),findOne:q=>query(employees.find(e=>e.tenantId===q.tenantId && e.userId===q.userId))};
    if(name==='mongoose')return {isValidObjectId:v=>/^[a-f\d]{24}$/.test(v)};
    if(name==='./workforce')return {assignments:require('../config/accessProfiles'),fail:(status,message)=>{throw Object.assign(new Error(message),{status})}};
  }
  return originalLoad.call(this,name,parent,...rest);
};
const rules=require('../utils/reporting');Module._load=originalLoad;
test('designation determines standard role; specialist access is optional and compatible',()=>{
  for(const title of ['Project Manager','Senior Manager','Managing Director','Chief Executive Officer','Team Lead'])assert.equal(rules.roleForDesignation(title),'Manager');
  for(const title of ['Developer','HR Executive','Assistant to Manager','Manager Intern'])assert.equal(rules.roleForDesignation(title),'Employee');
  assert.deepEqual(rules.accessForDesignation('Project Manager',null,{},'Admin'),{role:'Manager',duty:''});
  assert.deepEqual(rules.accessForDesignation('Recruiter',null,{duty:'Recruiter'},'Admin'),{role:'Employee',duty:'Recruiter'});
  assert.deepEqual(rules.accessForDesignation('Developer',{role:'Manager',duty:'Team lead'},{},'Admin'),{role:'Employee',duty:''});
  assert.deepEqual(rules.accessForDesignation('HR Executive',{role:'HR'},{},'Admin'),{role:'HR',duty:''});
  assert.deepEqual(rules.accessForDesignation('Director',{role:'Admin'},{hrAccess:false},'Admin'),{role:'Admin',duty:''});
  assert.throws(()=>rules.accessForDesignation('Developer',null,{duty:'Team lead'},'Admin'),{status:400});
});
test('reporting managers are active managerial profiles in the same tenant; cycle and self checks',async()=>{
  assert.deepEqual((await rules.eligibleManagers('a')).map(m=>m._id),[id(1),id(6)]);
  assert.equal(await rules.validateManager('a',id(5),id(1),null),id(1));
  for(const invalid of [id(2),id(3),id(4),id(5)])await assert.rejects(rules.validateManager('a',id(5),invalid,null),{status:400});
  await assert.rejects(rules.validateManager('a',id(1),id(1),null),/cycle/);
  await assert.rejects(rules.validateManager('a',id(6),id(1),null),/cycle/);
});
