const test = require('node:test');
const assert = require('node:assert/strict');
const csv = require('../utils/csv');

test('CSV export neutralises formulas and keeps columns intact', () => {
  assert.equal(csv([['=1+1', '@cmd', 'Rao, Asha', -5]]), `'=1+1,'@cmd,"Rao, Asha",-5`);
});
