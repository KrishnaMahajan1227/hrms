// Only a fully successful, matching setup can be reused by another process.
// A schema/index change or an explicit repair requests a full check again.
const { createHash } = require('node:crypto');
const version = 'hr-bootstrap-1';

function fingerprint(models, env) {
  const indexes = Object.keys(models).sort().map(key => {
    const model = models[key];
    return [key, model.collection.name, model.schema.indexes()];
  });
  return createHash('sha256')
    .update(JSON.stringify([version, Boolean(env.SUPERADMIN_INITIAL_PASSWORD), indexes]))
    .digest('hex');
}

async function checkSetup(mongoose, env) {
  const db = mongoose.connection.db;
  if (!env.VERCEL) return null;
  const markers = db.collection('hr_runtime_setup');
  const signature = fingerprint(mongoose.models, env);
  const key = { _id: 'schema' };
  const saved = env.HR_FORCE_SETUP === '1' ? null : await markers.findOne(key);
  // Recheck periodically on cold starts, including after restores.
  const ready = saved?.signature === signature && saved.completedAt > new Date(Date.now() - 86400000);
  async function complete() {
    try {
      await markers.updateOne(key, { $set: { signature, completedAt: new Date() } }, { upsert: true });
    } catch (error) {
      // Two independent instances can finish the same idempotent setup together.
      if (error.code !== 11000 || !(await markers.findOne({ ...key, signature }))) throw error;
    }
  }
  return { ready, complete };
}
module.exports = { checkSetup };
