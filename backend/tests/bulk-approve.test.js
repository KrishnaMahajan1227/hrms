const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');

test('bulk approve saves several weeks and their audit rows', {skip:!process.env.TEST_MONGO_URI,timeout:90000}, async t => {
  const url = new URL(process.env.TEST_MONGO_URI);
  url.pathname = '/hr_test_' + randomUUID().replaceAll('-', '');
  Object.assign(process.env, {MONGO_URI:url.toString(), TZ:'Asia/Kolkata', JWT_SECRET:randomUUID(), NODE_ENV:'test', SUPERADMIN_INITIAL_PASSWORD:''});
  const app = require('../server');
  const db = require('mongoose');
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => {
    server.close();
    await db.connection.dropDatabase();
    await db.disconnect();
  });
  const root = 'http://127.0.0.1:' + server.address().port + '/api';
  await fetch(root + '/ready');
  const {users,staff,tenantId} = await require('./megvica-fixture')();
  const Sheet = db.model('Timesheet');
  const sheets = await Sheet.create(['kartik','sujal'].map(k => ({tenantId,employeeId:staff[k]._id,
    weekStart:new Date('2026-12-14T00:00:00+05:30'),status:'Pending',totalHours:8})), {ordered:true});
  const token = require('jsonwebtoken').sign({_id:users.krishna.id}, process.env.JWT_SECRET);
  const res = await fetch(root + '/timesheets/bulk-approve', {method:'POST',
    headers:{'Content-Type':'application/json',Authorization:'Bearer ' + token},
    body:JSON.stringify({ids:sheets.map(s => s.id)})});
  assert.equal(res.status, 200);
  assert.equal(await Sheet.countDocuments({status:'Approved'}), 2);
  assert.equal(await db.model('AuditLog').countDocuments({action:'updated timesheet status'}), 2);
});
