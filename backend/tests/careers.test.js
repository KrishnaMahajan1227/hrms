// Website application to onboarding, on a temporary database of the test replica set.
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const path = require('node:path');
const mongoose = require('mongoose');
const User = require('../models/User');
const { roleModules } = require('../utils/workforce');

test('careers website to hiring', { skip: !process.env.TEST_MONGO_URI, timeout: 90000 }, async t => {
  const uri = new URL(process.env.TEST_MONGO_URI);
  uri.pathname = '/hr_careers_' + randomUUID().replaceAll('-', '');
  await mongoose.connect(uri.toString());
  const password = randomUUID();
  for (const [tenantId, email] of [['Acme', 'admin@acme.test'], ['Other', 'admin@other.test']]) {
    await User.create({ name: 'Admin', email, tenantId, password, role: 'Admin', modules: roleModules.Admin });
  }
  const port = String(Number(process.env.TEST_PORT || 5099) + 1);
  const child = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), stdio: 'ignore', env: {
    ...process.env, NODE_ENV: 'test', MONGO_URI: uri.toString(), JWT_SECRET: randomUUID(), PORT: port,
    CORS_ORIGINS: 'https://app.example.test' } });
  t.after(async () => {
    child.kill();
    try { await mongoose.connection.dropDatabase(); } finally { await mongoose.disconnect(); }
  });
  const root = 'http://127.0.0.1:' + port + '/api';
  for (let i = 0; i < 100; i++) {
    if ((await fetch(root).catch(() => null))?.ok) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  const request = (token, method, route, body, headers = {}) => fetch(root + route, { method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }), ...headers },
    body: body && JSON.stringify(body) });
  const call = async (token, method, route, body, expected = 200) => {
    const res = await request(token, method, route, body);
    const raw = await res.text();
    assert.equal(res.status, expected, `${method} ${route} ${raw}`);
    return raw && JSON.parse(raw);
  };
  const admin = (await call(null, 'POST', '/auth/login', { email: 'admin@acme.test', password })).token;
  const otherAdmin = (await call(null, 'POST', '/auth/login', { email: 'admin@other.test', password })).token;

  const job = await call(admin, 'POST', '/jobs', { title: 'React Developer', workLocation: 'Remote', team: 'Engineering' });
  const listed = () => call(null, 'GET', '/public/jobs?tenantId=Acme');
  const apply = (extra, expected = 201) => call(null, 'POST', '/public/candidates/apply',
    { tenantId: 'Acme', name: 'Asha', email: 'asha@example.test', jobId: job._id, ...extra }, expected);

  await t.test('publish and close control what websites show', async () => {
    assert.equal((await listed()).length, 0);
    await call(admin, 'PUT', `/jobs/${job._id}/status`, { status: 'Open' });
    assert.equal((await listed())[0].workLocation, 'Remote');
    assert.equal((await listed())[0].team, 'Engineering');
  });
  await t.test('any website may call the careers API, but not private APIs', async () => {
    const origin = { Origin: 'https://company-site.example' };
    const open = await request(null, 'GET', '/public/jobs?tenantId=Acme', null, origin);
    assert.equal(open.headers.get('access-control-allow-origin'), '*');
    const closed = await request(null, 'GET', '/jobs', null, origin);
    assert.equal(closed.headers.get('access-control-allow-origin'), null);
    const preflight = await request(null, 'OPTIONS', '/public/candidates/apply', null,
      { ...origin, 'Access-Control-Request-Method': 'POST' });
    assert.equal(preflight.status, 204);
  });
  const cv = Buffer.from('%PDF-1.4 test resume').toString('base64');
  await t.test('application with a CV arrives once and alerts HR', async () => {
    await apply({ email: '' }, 400);
    await apply({ resumeUrl: 'javascript:alert(1)' }, 400);
    await apply({ resume: { filename: 'cv.pdf', data: Buffer.from('not a pdf').toString('base64') } }, 400);
    await apply({ resume: { filename: 'cv.pdf', data: cv }, notes: 'Hello' });
    await apply({ email: 'ASHA@example.test' });
    await apply({ email: 'bot@example.test', website: 'spam' });
    const rows = await call(admin, 'GET', '/candidates');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].source, 'Careers');
    assert.equal(rows[0].coverNote, 'Hello');
    const notes = await call(admin, 'GET', '/workplace/notifications');
    assert(notes.some(item => item.title === 'New job application' && item.to.includes(rows[0]._id)));
    assert.equal((await call(admin, 'GET', '/jobs'))[0].newApplicants, 1);
  });
  const [candidate] = await call(admin, 'GET', '/candidates');
  await t.test('CV download stays inside the company', async () => {
    const file = await request(admin, 'GET', `/candidates/${candidate._id}/resume`);
    assert.equal(file.status, 200);
    assert.equal(await file.text(), '%PDF-1.4 test resume');
    await call(otherAdmin, 'GET', `/candidates/${candidate._id}/resume`, undefined, 404);
    await call(null, 'GET', `/candidates/${candidate._id}/resume`, undefined, 401);
  });
  await t.test('screen, offer, hire and onboard', async () => {
    await call(admin, 'PUT', `/candidates/${candidate._id}`, { rating: 4, notes: 'Strong' });
    assert.equal((await call(admin, 'GET', `/candidates/${candidate._id}`)).rating, 4);
    await call(admin, 'GET', '/candidates?q=' + encodeURIComponent('(['));
    const offer = await call(admin, 'POST', '/offers', { candidateId: candidate._id, title: 'Developer' }, 201);
    await call(admin, 'PUT', `/offers/${offer._id}/status`, { status: 'Accepted' });
    const hired = await call(admin, 'POST', '/onboarding/hire', { candidateId: candidate._id, name: 'Asha',
      email: 'asha@example.test', designation: 'Developer', modules: ['Onboarding'] }, 201);
    assert(hired.temporaryPassword);
    assert.equal((await call(admin, 'GET', '/onboarding')).length, 4);
  });
  await t.test('jobs with applicants are closed, not deleted', async () => {
    await call(admin, 'DELETE', `/jobs/${job._id}`, undefined, 409);
    await call(admin, 'PUT', `/jobs/${job._id}/status`, { status: 'Closed' });
    assert.equal((await listed()).length, 0);
    await apply({ email: 'late@example.test' }, 404);
  });
});
