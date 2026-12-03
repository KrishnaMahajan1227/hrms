// Starts the packaged application from any working directory.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
const { createHash, randomBytes } = require('node:crypto');
const backend = path.join(__dirname, 'backend');

function run(command, args) {
  const result = spawnSync(command,args,{ cwd:backend, env:process.env, stdio:'inherit' });
  if(result.error) throw result.error;
  if(result.status !== 0) process.exit(result.status || 1);
}

function importSettings(archive, file, dotenv) {
  const isWindows = process.platform==='win32';
  let bytes;
  try {
    bytes=execFileSync(isWindows?'tar.exe':'unzip',isWindows?['-xOf',archive,'.env']:['-p',archive,'.env'],
      {maxBuffer:65536,stdio:['ignore','pipe','pipe']});
  } catch {
    throw new Error('Could not read .env from scripts.zip. Copy the original backend .env into the backend folder and restart.');
  }
  const data=dotenv.parse(bytes);
  if(!/^mongodb(?:\+srv)?:\/\//.test(data.MONGO_URI || '')) throw new Error('scripts.zip must contain the backend .env with its MongoDB connection.');
  const keys=['MONGO_URI','JWT_SECRET','PORT','TZ','PUBLIC_TENANT_ID','CORS_ORIGINS'];
  const lines=[];
  for(const key of keys){
    if(!data[key]) continue;
    const text=data[key];
    const quote=["'",'"',String.fromCharCode(96)].find(c=>!text.includes(c));
    if(!quote || /[\r\n]/.test(text)) throw new Error('Copy your original backend .env manually to preserve its quoted settings.');
    const line=key+'='+quote+text+quote;
    if(dotenv.parse(line)[key]!==text) throw new Error('Copy your original backend .env manually to preserve its settings.');
    lines.push(line);
  }
  fs.writeFileSync(file,lines.join('\n')+'\n',{flag:'wx',mode:0o600});
  console.log('Imported workspace settings from your local scripts.zip.');
}

function start() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if(major < 22 || (major===22 && minor<12)) throw new Error('Install Node.js 22.12 or newer and open a new terminal.');
  if(!fs.existsSync(path.join(backend,'scripts/setup-superadmin.js')) ||
     !fs.existsSync(path.join(__dirname,'frontend/dist/index.html'))) {
    throw new Error('Extract the complete HR Suite ZIP together, then run the launcher from that folder.');
  }
  const lock = fs.readFileSync(path.join(backend,'package-lock.json'));
  const signature = createHash('sha256').update(lock).update(process.versions.modules).digest('hex');
  const stamp = path.join(backend,'node_modules','.hr-installed');
  if(!fs.existsSync(stamp) || fs.readFileSync(stamp,'utf8')!==signature || !fs.existsSync(path.join(backend,'node_modules','mongoose','package.json'))) {
    console.log('Installing backend dependencies from the packaged lockfile…');
    if(process.platform==='win32') run(process.env.ComSpec || 'cmd.exe',['/d','/c','npm.cmd ci --omit=dev --no-audit --no-fund']);
    else run('npm',['ci','--omit=dev','--no-audit','--no-fund']);
    fs.writeFileSync(stamp,signature);
  }
  const file = path.join(backend,'.env');
  const makeSecret = () => randomBytes(48).toString('hex');
  const dotenv=require('./backend/node_modules/dotenv');
  const archive=path.join(__dirname,'scripts.zip');
  if(!fs.existsSync(file) && fs.existsSync(archive)) importSettings(archive,file,dotenv);
  if(!fs.existsSync(file)) {
    const template = fs.readFileSync(path.join(backend,'.env.example'),'utf8');
    fs.writeFileSync(file,template.replace(/^JWT_SECRET=.*$/m,'JWT_SECRET='+makeSecret()),{flag:'wx',mode:0o600});
    console.log('Created backend/.env with a local replica-set connection. For an existing database, set MONGO_URI in that file before continuing.');
  }
  const settings=dotenv.parse(fs.readFileSync(file));
  if(!process.env.JWT_SECRET && !settings.JWT_SECRET) fs.appendFileSync(file,'\nJWT_SECRET='+makeSecret()+'\n');
  dotenv.config({path:file,quiet:true});
  if(!process.env.MONGO_URI) throw new Error('Set MONGO_URI in backend/.env to your MongoDB replica set, including the database name.');
  if(!process.env.JWT_SECRET || process.env.JWT_SECRET.length<32) throw new Error('JWT_SECRET in backend/.env must contain at least 32 characters.');
  process.env.NODE_ENV='production';
  run(process.execPath,['scripts/setup-superadmin.js']);
  console.log('Once the server is ready, open http://localhost:'+(process.env.PORT || 5000)+'. Keep this terminal open while using it.');
  run(process.execPath,['server.js']);
}
try{start();}catch(error){console.error(error.message);process.exitCode=1;}
