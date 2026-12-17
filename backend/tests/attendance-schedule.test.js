const test = require('node:test');
const assert = require('node:assert/strict');
const { previousIndiaDate } = require('../utils/attendanceSchedule');

test('attendance schedule targets the completed Indian calendar day', () => {
  assert.equal(previousIndiaDate(new Date('2026-12-17T19:00:00Z')), '2026-12-17');
  assert.equal(previousIndiaDate(new Date('2026-12-17T19:59:00Z')), '2026-12-17');
  assert.equal(previousIndiaDate(new Date('2026-12-31T19:00:00Z')), '2026-12-31');
  assert.equal(previousIndiaDate(new Date('2028-02-29T19:00:00Z')), '2028-02-29');
});
