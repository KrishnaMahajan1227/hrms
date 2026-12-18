// Serverless-safe startup: one in-flight initialization per process. Never leak URI/credentials.
const { checkSetup } = require('./schemaSetup');
const messages = Object.freeze({
  MONGO_URI_MISSING: 'MongoDB connection string is not configured.',
  MONGO_URI_INVALID: 'MongoDB connection string is invalid.',
  MONGO_URI_LOCAL: 'A deployed server cannot use a local MongoDB address.',
  JWT_SECRET_INVALID: 'Server authentication configuration is missing or invalid.',
  MONGO_AUTH_FAILED: 'MongoDB rejected the database credentials.',
  MONGO_UNREACHABLE: 'MongoDB could not be reached. Check Atlas network access and cluster status.',
  MONGO_REPLICA_REQUIRED: 'MongoDB must support transactions (replica set or sharded cluster).',
  MONGO_INDEX_CONFLICT: 'Database indexes need attention before the application can start.',
  MONGO_PERMISSION_DENIED: 'The database user lacks required permissions.',
  MONGO_INITIALIZATION_FAILED: 'Database initialization could not complete.',
  PLATFORM_INITIALIZATION_FAILED: 'Company or platform account initialization could not complete.',
});
class DatabaseStartupError extends Error {
  constructor(code) { super(messages[code]); this.name = 'DatabaseStartupError'; this.code = code; }
}
function databaseConfig(env) {
  const uri = (env.MONGO_URI || '').trim() || (env.MONGODB_URI || '').trim();
  if (!uri) throw new DatabaseStartupError('MONGO_URI_MISSING');
  if (!/^mongodb(?:\+srv)?:\/\/[^\s]+$/i.test(uri)) throw new DatabaseStartupError('MONGO_URI_INVALID');
  const authority = uri.split('://')[1].split('/')[0].split('?')[0].split('@').pop();
  if (env.VERCEL && authority.split(',').some(host => /^(?:localhost|127(?:\.\d+){3}|\[::1\]|0\.0\.0\.0)(?::\d+)?$/i.test(host))) {
    throw new DatabaseStartupError('MONGO_URI_LOCAL');
  }
  if ((env.JWT_SECRET || '').length < 32 || !env.JWT_SECRET.trim()) throw new DatabaseStartupError('JWT_SECRET_INVALID');
  return uri;
}
function classify(error, stage) {
  if (error instanceof DatabaseStartupError) return error;
  if (error?.code === 18 || error?.codeName === 'AuthenticationFailed' || /authentication failed|bad auth/i.test(error?.message || '')) return new DatabaseStartupError('MONGO_AUTH_FAILED');
  if (error?.code === 13 || error?.codeName === 'Unauthorized') return new DatabaseStartupError('MONGO_PERMISSION_DENIED');
  if ([85, 86, 11000].includes(error?.code)) return new DatabaseStartupError('MONGO_INDEX_CONFLICT');
  if (error?.name === 'MongoParseError') return new DatabaseStartupError('MONGO_URI_INVALID');
  if (stage === 'connect' || /ServerSelection|Network|NotConnected|TopologyClosed|PoolCleared/i.test(error?.name || '')) return new DatabaseStartupError('MONGO_UNREACHABLE');
  return new DatabaseStartupError(stage === 'platform' ? 'PLATFORM_INITIALIZATION_FAILED' : 'MONGO_INITIALIZATION_FAILED');
}
function createDatabaseInitializer({ mongoose, env = process.env, initializeCompanies, logger = console }) {
  let inFlight, initialized = false;
  // A disconnect invalidates readiness; pending callers still share one attempt.
  mongoose.connection.on('disconnected', () => { initialized = false; });
  mongoose.connection.on('error', error => { logger.error('[HR database] connection event', classify(error, 'connect').code); });
  async function initialize() {
    let stage = 'configuration';
    try {
      const uri = databaseConfig(env);
      stage = 'connect';
      if (mongoose.connection.readyState !== 1) {
        await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000, maxPoolSize: 10, maxConnecting: 4, minPoolSize: 0, maxIdleTimeMS: 60000 });
      }
      stage = 'topology';
      const hello = await mongoose.connection.db.admin().command({ hello: 1 });
      if (!hello.setName && hello.msg !== 'isdbgrid') throw new DatabaseStartupError('MONGO_REPLICA_REQUIRED');
      stage = 'indexes';
      const setup = await checkSetup(mongoose, env);
      if (!setup?.ready) {
        // Explicit index creation can retry after transient failures, unlike a rejected Model.init() cache.
        // Do not serve writes without the existing unique-index guarantees.
        const results = await Promise.allSettled(Object.values(mongoose.models).map(async model => {
          // One native command per collection, preserving key order, uniqueness,
          // TTL, text and partial-index options. This also creates missing collections.
          const specs = model.schema.indexes().map(([key,options])=>({key,...options}));
          if (specs.length) return model.collection.createIndexes(specs);
          try { await model.createCollection(); } catch (error) { if (error.code !== 48) throw error; }
        }));
        const failed = results.find(result => result.status === 'rejected');
        if (failed) throw failed.reason;
        for (const name of ['Department', 'Designation', 'Location']) {
          const model = mongoose.model(name);
          const indexes = await model.collection.indexes();
          if (indexes.some(i => i.unique && i.name === 'tenantId_1_name_1') && indexes.some(i => i.unique && i.name === 'name_1')) {
            try { await model.collection.dropIndex('name_1'); } catch (error) { if (error.code !== 27) throw error; }
          }
        }
        stage = 'platform';
        await initializeCompanies();
        await setup?.complete();
      }
      if (mongoose.connection.readyState !== 1) throw new DatabaseStartupError('MONGO_UNREACHABLE');
      initialized = true;
      logger.log('[HR database] ready');
    } catch (error) {
      initialized = false;
      const safe = classify(error, stage);
      logger.error('[HR database] startup failed', stage, safe.code);
      throw safe;
    }
  }
  function ensureDatabase() {
    if (initialized && mongoose.connection.readyState === 1) return Promise.resolve();
    if (!inFlight) inFlight = initialize().finally(() => { inFlight = undefined; });
    return inFlight;
  }
  return { ensureDatabase };
}
module.exports = { databaseConfig, classify, createDatabaseInitializer, DatabaseStartupError };
