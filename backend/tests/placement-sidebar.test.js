const test = require('node:test');
const assert = require('node:assert/strict');

test('Employee setup returns roles and departments even on an empty company', async t => {
  const { placementOptions } = require('../utils/employeePlacement');
  for (const name of ['Department', 'Designation']) {
    t.mock.method(require('../models/' + name), 'find', () => ({
      select() { return this; }, async lean() { return []; }
    }));
  }
  t.mock.method(require('../models/Employee'), 'aggregate', async () => []);
  t.mock.method(require('../models/Location'), 'distinct', async () => []);
  let response;
  await placementOptions({user:{tenantId:'Sample'}}, {json(data) { response = data; }});
  assert.equal(response.designationRoles['Sales Manager'], 'Manager');
  assert.equal(response.designationRoles['Sales Executive'], 'Employee');
  assert(response.accessProfiles.some(item => item.name === 'Team lead' && item.role === 'Manager'));
});

test('Each sidebar route selects a single permitted destination, including personal and team views', async () => {
  const {workspaceMenu,selectedDestination} = await import('../../frontend/src/components/workspaceMenu.mjs');
  const {roleModules,assignments,effectiveModules} = require('../utils/workforce');
  const accounts = ['Admin','Manager','HR','Employee'].map(role=>({role,modules:roleModules[role]}));
  for (const [duty, profile] of Object.entries(assignments)) {
    const user={role:profile.role, duty, modules:roleModules[profile.role]};
    accounts.push({...user,modules:effectiveModules(user)});
  }
  for (const account of accounts) {
    const links = workspaceMenu({...account,employeeId:'linked'}).flatMap(group=>group.links);
    for (const link of links) {
      const url = new URL(link.to, 'http://localhost');
      assert.deepEqual(links.filter(page=>selectedDestination(page,url,account.role)), [link]);
    }
    for (const path of ['/attendance','/leaves','/timesheets']) {
      assert.equal(links.filter(link=>link.path===path).length,account.role==='Employee'?1:2);
    }
    if (account.role === 'Employee') assert(!links.some(link=>link.path==='/approvals'));
  }
});

test('Local attendance fields preserve local midnight and unchanged punch seconds', async () => {
  const { localDay,localMinute,punchInstant } = await import('../../frontend/src/localDate.mjs');
  const midnight = new Date(2026, 11, 17, 0, 0, 0).toISOString();
  const punch = new Date(2026, 11, 17, 9, 15, 43, 217).toISOString();
  assert.equal(localDay(midnight), '2026-12-17');
  assert.equal(localMinute(punch), '2026-12-17T09:15');
  assert.equal(punchInstant('2026-12-17T09:15',punch),punch);
  assert.equal(punchInstant('2026-12-17T09:20',punch),new Date(2026,11,17,9,20).toISOString());
  assert.equal(punchInstant('',punch),null);
});
