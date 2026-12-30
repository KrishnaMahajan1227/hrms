const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

test('new leave year renews balances once, with carry forward', { skip: !process.env.TEST_MONGO_URI }, async () => {
  await mongoose.connect(process.env.TEST_MONGO_URI, { dbName: 'leave_year_test' });
  try {
    const Employee = require('../models/Employee'), Leave = require('../models/Leave'), LeavePolicy = require('../models/LeavePolicy');
    const { rollover } = require('../utils/leaveYear');
    await mongoose.connection.dropDatabase();
    await LeavePolicy.create({ tenantId: 't', casual: 12, sick: 8, maternity: 100, carryCasual: 3 });
    const _id = new mongoose.Types.ObjectId();
    await Employee.collection.insertOne({ _id, tenantId: 't', leaveBalance: { casual: 5, sick: 4, maternity: 2 } });
    await Leave.collection.insertOne({ tenantId: 't', employeeId: _id, leaveType: 'casual', status: 'Manager_Approved', deferred: true, chargedDays: 2, startDate: new Date(2027, 0, 5) });
    await rollover('t', 2026);
    assert.equal((await Employee.findById(_id).lean()).leaveBalance.casual, 5);
    await rollover('t', 2027);
    await rollover('t', 2027);
    const row = await Employee.findById(_id).lean();
    assert.deepEqual([row.leaveBalance.casual, row.leaveBalance.sick, row.leaveBalance.maternity, row.leaveYear], [13, 8, 100, 2027]);
  } finally {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
