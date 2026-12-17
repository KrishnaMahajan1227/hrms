// Create a local configuration only when no .env or external database settings exist.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createInterface } = require('node:readline/promises');
const { Writable } = require('node:stream');
const env = path.resolve(__dirname, '../.env');
async function configure() {
  if (fs.existsSync(env) || process.env.MONGO_URI) {
    require('dotenv').config({ path: env, quiet: true });
    if (!process.env.MONGO_URI || (process.env.JWT_SECRET || '').length < 32) {
      throw new Error(
        'Check MONGO_URI and JWT_SECRET (at least 32 characters) in backend/.env. Existing settings were preserved.',
      );
    }
    console.log('Existing backend settings retained.');
    return;
  }
  if (!process.stdin.isTTY)
    throw new Error('Restore backend/.env or run npm run configure in an interactive terminal.');
  console.log('For an existing installation you can copy your previous backend/.env and restart.');
  process.stdout.write('MongoDB replica set or Atlas connection string with database name (hidden): ');
  const hidden = new Writable({
    write(_chunk, _encoding, done) {
      done();
    },
  });
  const rl = createInterface({ input: process.stdin, output: hidden, terminal: true });
  let uri;
  try {
    uri = (await rl.question('')).trim();
  } finally {
    rl.close();
    console.log();
  }
  if (!/^mongodb(?:\+srv)?:\/\/[^/\s]+\/[^?\s]+(?:\?.*)?$/.test(uri) || /["\r\n]/.test(uri))
    throw new Error('Enter a valid MongoDB URI including the database name. No file was written.');
  fs.writeFileSync(
    env,
    'PORT=5000\nTZ=Asia/Kolkata\nMONGO_URI="' +
      uri +
      '"\nJWT_SECRET=' +
      crypto.randomBytes(48).toString('hex') +
      '\nPUBLIC_TENANT_ID=\nCORS_ORIGINS=\n',
    { flag: 'wx', mode: 0o600 },
  );
  console.log(
    'Created backend/.env. For an empty database, run npm run setup:superadmin before signing in.',
  );
}
configure().catch((err) => {
  console.error(err.code || err.message);
  process.exitCode = 1;
});
