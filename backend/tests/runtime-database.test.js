const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { databaseConfig, classify, createDatabaseInitializer } = require('../config/runtimeDatabase');
const env = { MONGO_URI: 'mongodb+srv://example.invalid/hr_test', JWT_SECRET: 'x'.repeat(32), VERCEL: '1' };
const quiet = { log() {}, error() {} };
function fake() {
  const connection = Object.assign(new EventEmitter(), { readyState: 0 });
  let marker;
  connection.db = { collection: () => ({
    findOne: async () => marker,
    updateOne: async (_, op) => { marker = op.$set; },
  }), admin: () => ({ command: async () => ({ setName: 'rs0' }) }) };
  const model = { schema: { indexes: () => [[{tenantId:1,name:1},{unique:true}]] }, createCollection: async () => {}, collection: { createIndexes:async()=>{}, indexes: async () => [], dropIndex: async () => {} } };
  let connects = 0, platforms = 0;
  const mongoose = { connection, models: { Department: model, Designation: model, Location: model }, model: () => model, connect: async () => { connects++; connection.readyState = 1; } };
  const initializer = createDatabaseInitializer({ mongoose, env, initializeCompanies: async () => { platforms++; }, logger: quiet });
  return { mongoose, connection, model, ...initializer, counts: () => [connects, platforms] };
}
test('accepts Vercel MongoDB alias and rejects missing or local hosted config', () => {
  assert.equal(databaseConfig(env), env.MONGO_URI);
  assert.equal(databaseConfig({ ...env, MONGO_URI: '', MONGODB_URI: env.MONGO_URI }), env.MONGO_URI);
  assert.throws(() => databaseConfig({ ...env, MONGO_URI: '' }), { code: 'MONGO_URI_MISSING' });
  assert.throws(() => databaseConfig({ ...env, MONGO_URI: 'http://example.invalid' }), { code: 'MONGO_URI_INVALID' });
  assert.throws(() => databaseConfig({ ...env, MONGO_URI: 'mongodb://localhost:27017/test' }), { code: 'MONGO_URI_LOCAL' });
  assert.throws(() => databaseConfig({ ...env, JWT_SECRET: 'short' }), { code: 'JWT_SECRET_INVALID' });
});
test('concurrent cold starts share initialization, warm requests reuse it, disconnect reconnects without repeating completed schema work', async () => {
  const f = fake();
  const a = f.ensureDatabase(), b = f.ensureDatabase();
  assert.equal(a,b);
  await Promise.all([a,b]);
  await f.ensureDatabase();
  assert.deepEqual(f.counts(),[1,1]);
  f.connection.readyState = 0; f.connection.emit('disconnected');
  await f.ensureDatabase();
  assert.deepEqual(f.counts(),[2,1]);
  f.model.schema.indexes = () => [[{tenantId:1},{}]];
  f.connection.readyState = 0; f.connection.emit('disconnected');
  await f.ensureDatabase();
  assert.deepEqual(f.counts(),[3,2]);
});
test('connection rejection can retry and error message never includes connection string', async () => {
  const f = fake(), original = f.mongoose.connect;
  f.mongoose.connect = async () => { throw Object.assign(new Error('private credential example'), { name: 'MongooseServerSelectionError' }); };
  await assert.rejects(f.ensureDatabase(), error => error.code === 'MONGO_UNREACHABLE' && !error.message.includes('private credential'));
  f.mongoose.connect = original;
  await f.ensureDatabase();
  assert.deepEqual(f.counts(),[1,1]);
});
test('index failures do not mark database ready, and can retry without reconnecting', async () => {
  const f = fake();
  f.model.collection.createIndexes = async () => { throw Object.assign(new Error('private data'), { code: 11000 }); };
  await assert.rejects(f.ensureDatabase(), { code: 'MONGO_INDEX_CONFLICT' });
  assert.deepEqual(f.counts(),[1,0]);
  f.model.collection.createIndexes = async () => {};
  await f.ensureDatabase();
  assert.deepEqual(f.counts(),[1,1]);
});
test('standalone topology stays unavailable and auth/permission codes are distinct', async () => {
  const f = fake();
  f.connection.db.admin = () => ({ command: async () => ({}) });
  await assert.rejects(f.ensureDatabase(), { code: 'MONGO_REPLICA_REQUIRED' });
  assert.equal(classify({ code: 18 },'connect').code,'MONGO_AUTH_FAILED');
  assert.equal(classify({ code: 13 },'indexes').code,'MONGO_PERMISSION_DENIED');
});
test('frontend differentiates verified startup errors, proxy HTML, timeout and healthy API', async () => {
  const { apiStartupMessage } = await import('../../frontend/src/api.js');
  const release = 'hr-suite-2026.12.17';
  assert.match(apiStartupMessage(503,{release,code:'MONGO_URI_MISSING'}),/MONGO_URI_MISSING/);
  assert.match(apiStartupMessage(504,null),/timed out/);
  assert.match(apiStartupMessage(200,null),/routing/);
  assert.match(apiStartupMessage(503,{release:'other',code:'MONGO_URI_MISSING'}),/function failed/);
  assert.equal(apiStartupMessage(200,{release,database:'connected'}),'');
});

test('a failed platform setup is never published as ready', async () => {
  const f=fake();
  let attempts=0;
  const init=createDatabaseInitializer({
    mongoose:f.mongoose,env,logger:quiet,
    initializeCompanies:async()=>{if(++attempts===1)throw new Error('failed')},
  });
  await assert.rejects(init.ensureDatabase(), {code:'PLATFORM_INITIALIZATION_FAILED'});
  await init.ensureDatabase();
  assert.equal(attempts,2);
  await f.ensureDatabase();
  assert.deepEqual(f.counts(),[1,0]);
});

test('forced schema setup checks indexes even with a completed marker', async () => {
  const f=fake();
  await f.ensureDatabase();
  const forced=createDatabaseInitializer({
    mongoose:f.mongoose,env:{...env,HR_FORCE_SETUP:'1'},logger:quiet,initializeCompanies:async()=>{},
  });
  f.model.collection.createIndexes=async()=>{throw Object.assign(new Error('conflict'),{code:85})};
  await assert.rejects(forced.ensureDatabase(),{code:'MONGO_INDEX_CONFLICT'});
});

test('one index command per collection retains compound, partial and TTL definitions', async () => {
  const f = fake();
  const groups = [];
  f.model.schema.indexes = () => [
    [{tenantId:1,employeeId:1},{unique:true,partialFilterExpression:{active:true}}],
    [{expiresAt:1},{expireAfterSeconds:0}]
  ];
  f.model.collection.createIndexes = async specs => groups.push(specs);
  await f.ensureDatabase();
  assert.equal(groups.length,3);
  assert.deepEqual(groups[0],[
    {key:{tenantId:1,employeeId:1},unique:true,partialFilterExpression:{active:true}},
    {key:{expiresAt:1},expireAfterSeconds:0}
  ]);
});
