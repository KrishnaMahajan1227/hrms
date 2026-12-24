const test = require('node:test');
const assert = require('node:assert/strict');
const { netDay } = require('../utils/breaks');
const { validateEntries } = require('../utils/projectRules');

const row = (start, end, more) => ({ day: 3, start, end, task: 'Build', hours: 0, ...more });

test('breaks are listed but never counted', () => {
  const rows = netDay([row('10:00', '19:00'), row('13:00', '13:30', { task: 'Lunch break', isBreak: true, hours: 0.5 }),
    row('16:00', '16:15', { task: 'Short break', isBreak: true, hours: 0.25 })], 3);
  assert.equal(rows[0].hours, 8.25);
  assert.equal(validateEntries(rows), 8.25);
});

test('an old "Lunch Break" row typed as work stops counting', () => {
  const rows = netDay([row('10:00', '11:45'), row('11:45', '12:15', { task: 'Lunch Break', hours: 0.5 })], 3);
  assert.equal(rows[1].isBreak, true);
  assert.equal(validateEntries(rows), 1.75);
});

test('removing a break gives the time back', () => {
  assert.equal(netDay([row('10:00', '19:00', { hours: 8.5 })], 3)[0].hours, 9);
});
