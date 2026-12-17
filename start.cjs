// Run from a fresh extraction. No credentials or database records are written by this launcher.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const root = __dirname;
const backend = path.join(root, 'backend');
const frontend = path.join(root, 'frontend');
const installOnly = process.argv.includes('--install');

function stop(message) {
  console.error('\n' + message);
  process.exit(1);
}

function npm(cwd, args) {
  const windows = process.platform === 'win32';
  // Only fixed arguments are passed to npm.cmd. The working directory can contain spaces.
  const result = spawnSync(windows ? 'npm.cmd' : 'npm', args, {
    cwd, shell: windows, stdio: 'inherit',
    env: { ...process.env, VITE_API_URL: '' }
  });
  if (result.error?.code === 'ENOENT') stop('npm is missing. Install Node.js with npm, then reopen this folder.');
  if (result.status !== 0) stop('npm ' + args[0] + ' failed in ' + path.basename(cwd) + '. Check the error above and retry.');
}

function install(cwd) {
  const stamp = path.join(cwd, 'node_modules', '.hr-suite-installed');
  const hash = createHash('sha256').update(process.platform + process.arch + process.versions.modules);
  for (const file of ['package.json', 'package-lock.json']) hash.update(fs.readFileSync(path.join(cwd, file)));
  const signature = hash.digest('hex');
  const manifest = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'));
  const required = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies });
  const complete = fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === signature &&
    required.every(name => fs.existsSync(path.join(cwd, 'node_modules', name, 'package.json')));
  if (complete && !installOnly) return;
  console.log('Installing locked dependencies for ' + path.basename(cwd) + '...');
  npm(cwd, ['ci', '--include=dev', '--no-audit', '--no-fund']);
  fs.writeFileSync(stamp, signature);
}

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 20)) stop('Use Node.js 22.20 or later with npm.');
if (!installOnly && !fs.existsSync(path.join(backend, '.env')) && !(process.env.MONGO_URI && process.env.JWT_SECRET)) {
  stop('Copy your existing backend/.env into this project. For a new setup follow README_UPDATE.md, then run again.');
}
install(backend);
install(frontend);
console.log('Building the local web app...');
npm(frontend, ['run', 'build']);
if (!installOnly) {
  process.chdir(backend);
  process.env.NODE_ENV = 'production';
  require('./backend/server.js').startLocal();
}
