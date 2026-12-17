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
