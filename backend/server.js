// server.js
const express = require('express');
const mongoose = require('mongoose');
mongoose.set('transactionAsyncLocalStorage', true);
require('dotenv').config({ quiet: true, path: require('node:path').join(__dirname,'.env') });
// The HR calendar uses Indian local dates, including in serverless functions.
process.env.TZ = process.env.VERCEL ? 'Asia/Kolkata' : (process.env.TZ || 'Asia/Kolkata');
const cors = require('cors');
const cron = require('node-cron');
const { timingSafeEqual } = require('node:crypto');
const { previousIndiaDate } = require('./utils/attendanceSchedule');

// Routes
const authRoutes = require('./routes/auth');
const employeesRoutes = require('./routes/employees');
const orgStructureRoutes = require('./routes/orgStructure');
const attendanceRoutes = require('./routes/attendance');
const leaveRoutes = require('./routes/leaves');
const timesheetRoutes = require('./routes/timesheets');
const jobsRoutes = require('./routes/jobs');
const candidatesRoutes = require('./routes/candidates');
const onboardingRoutes = require('./routes/onboarding');
const publicRoutes = require('./routes/public');
const offersRoutes = require('./routes/offers');
const holidaysRoutes = require('./routes/holidays');
const shiftsRoutes = require('./routes/shifts');

// Controllers
const { markDaily } = require('./controllers/attendanceController');



const app = express();

// ---------- Middlewares ----------
const origins = (process.env.CORS_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean);
if (origins.length) app.use(cors({ origin: origins }));
app.disable('x-powered-by');
app.use((_req,res,next)=>{res.set({'X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','X-Frame-Options':'DENY'});next();});
app.use('/api',(_req,res,next)=>{res.set('Cache-Control','no-store');next();});
app.use(express.json({limit:'100kb'}));
app.use('/api',(req,res,next)=>{
  const stack=[req.body,req.query];
  while(stack.length){
    const obj=stack.pop();
    if(!obj || typeof obj!=='object')continue;
    for(const key of Object.keys(obj)){
      if(key.startsWith('$') || key.includes('.') || ['__proto__','constructor','prototype'].includes(key)) return res.status(400).json({message:'Invalid field name'});
      stack.push(obj[key]);
    }
  }
  next();
}); // parse JSON bodies

// Authenticate the scheduled endpoint before doing database work.
app.get('/api/cron/attendance', (req, res, next) => {
  const secret = process.env.CRON_SECRET;
  const supplied = Buffer.from(req.get('authorization') || '');
  const expected = Buffer.from(`Bearer ${secret || ''}`);
  if (!secret || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return res.status(401).json({ message: 'Unauthorized' });
  }
  next();
});

// Connect on demand in Vercel Functions. A warm instance shares the same promise.
app.use('/api', async (_req, res, next) => {
  try {
    await ensureDatabase();
    next();
  } catch (err) {
    console.error('Database unavailable:', err.name);
    res.status(503).json({ message: 'HR server database unavailable', release: 'hr-suite-2026.12.17', database: 'unavailable' });
  }
});

// ---------- Health ----------
app.get('/api', (req, res) => {
  res.json({ message: 'HR ERP API is running', release: 'hr-suite-2026.12.17', database: mongoose.connection.readyState===1?'connected':'unavailable' });
});

// Vercel invokes this once a day after midnight IST. Fail closed without a secret.
app.get('/api/cron/attendance', async (req, res) => {
  const date = previousIndiaDate();
  await markDaily(date);
  res.json({ ok: true, date });
});

// ---------- API Routes ----------
app.use('/api/platform',require('./routes/platform'));
app.use('/api/exits', require('./routes/exits'));
app.use('/api/operations', require('./routes/operations'));
app.use('/api/workplace', require('./routes/workplace'));
app.use('/api/auth', authRoutes);
app.use('/api/employees', employeesRoutes);
app.use('/api/org-structure', orgStructureRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/leaves', leaveRoutes);
app.use('/api/timesheets', timesheetRoutes);
app.use('/api/projects', require('./routes/projects'));
app.use('/api/jobs', jobsRoutes);
app.use('/api/candidates', candidatesRoutes);
app.use('/api/onboarding', onboardingRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/offers', offersRoutes);
app.use('/api/holidays', holidaysRoutes);
app.use('/api/shifts', shiftsRoutes);
app.use('/api/payroll', require('./routes/payroll'));
app.use('/api/performance', require('./routes/performance'));


const path = require('node:path');
const dist = path.resolve(__dirname, '../frontend/dist');
const hasFrontend = require('node:fs').existsSync(path.join(dist,'index.html'));
if (!process.env.VERCEL && hasFrontend && process.env.NODE_ENV !== 'test') {
  app.use((_req,res,next)=>{res.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");next();});
  app.use(express.static(dist, { index: false }));
  app.get(/^(?!\/api(?:\/|$)).*/, (req, res, next) => {
    if (path.extname(req.path) || !req.accepts('html')) return next();
    res.set('Cache-Control','no-cache');
    res.sendFile(path.join(dist, 'index.html'));
  });
}

// ---------- Not Found ----------
app.use((req, res, next) => {
  res.status(404).json({ message: 'Route not found' });
});

// ---------- Error Handler ----------
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.name === 'CastError' || err.name === 'ValidationError') {
    return res.status(400).json({ message: 'Invalid request data' });
  }
  if(err.name==='VersionError') return res.status(409).json({message:'This record changed. Reload and try again.'});
  if (err.code === 11000) {
    return res.status(409).json({ message: 'A record with those details already exists' });
  }
  const status = err.status || 500;
  if (status >= 500) {
    // Do not log credentials, form contents, query strings or raw database messages.
    const route = req.route?.path || 'unmatched';
    const frame = String(err.stack || '').split('\n').find(line => line.includes(' at ') && !line.includes('node_modules'));
    const reason = err instanceof ReferenceError && /^[\w$]+ is not defined$/.test(err.message) ? err.message : '';
    console.error('Request failed:',req.method,req.baseUrl + route,err.name,reason,frame?.trim() || '');
  }
  res.status(status).json({ message: status >= 500 ? 'Server error' : err.message });
});

// ---------- DB & Server ----------
let initialization;
function ensureDatabase() {
  if (!initialization) {
    initialization = (async () => {
      const uri = process.env.MONGO_URI;
      if (!uri || (process.env.JWT_SECRET || '').length < 32) {
        throw new Error('Set MONGO_URI and a JWT_SECRET of at least 32 characters.');
      }
      if (mongoose.connection.readyState !== 1) {
        await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000, maxPoolSize: 10 });
      }
      const hello = await mongoose.connection.db.admin().command({ hello: 1 });
      if (!hello.setName && hello.msg !== 'isdbgrid') throw new Error('A MongoDB replica set is required for transactional approvals');
      await Promise.all(Object.values(mongoose.models).map(model => model.init()));
      // Upgrade the original global name index after its tenant-scoped replacement is ready.
      for (const model of [mongoose.model('Department'), mongoose.model('Designation'), mongoose.model('Location')]) {
        const indexes = await model.collection.indexes();
        if (indexes.some(i => i.unique && i.name === 'tenantId_1_name_1') && indexes.some(i => i.unique && i.name === 'name_1')) {
          try { await model.collection.dropIndex('name_1'); } catch (err) { if (err.code !== 27) throw err; }
        }
      }
      await require('./utils/platform').initializeCompanies();
      console.log('MongoDB connected');
    })().catch(err => {
      initialization = undefined;
      throw err;
    });
  }
  return initialization.then(() => {
    if (mongoose.connection.readyState !== 1) throw new Error('MongoDB connection unavailable');
  });
}

async function startLocal() {
  await ensureDatabase();
  // Local/long-running installations retain the original attendance schedule.
  cron.schedule('59 23 * * *', async () => {
    try {
      await markDaily(new Date());
      console.log('[Cron] Attendance auto-mark complete');
    } catch (err) {
      console.error('[Cron] Attendance auto-mark failed:', err.name);
    }
  }, { timezone: 'Asia/Kolkata' });
  const PORT = process.env.PORT || 5000;
  return app.listen(PORT, (err) => {
    if (err) {
      console.error(err.code === 'EADDRINUSE'
        ? `Port ${PORT} is in use. Stop the previous HR server or change PORT in backend/.env.`
        : 'Could not start the HTTP server (' + err.code + ').');
      process.exit(1);
    }
    console.log(hasFrontend && process.env.NODE_ENV !== 'test'
      ? `HR Suite is ready at http://localhost:${PORT}/`
      : `API running on port ${PORT}. Use Vite or put the frontend build at ../frontend/dist.`);
  });
}

function startupFailure(err) {
  const hint = err.code === 18 ? 'MongoDB authentication failed. Check your database credentials.' :
    err.code === 11000 ? 'An existing duplicate prevents creation of a unique index. Check your database indexes.' :
    err.name === 'MongooseServerSelectionError' ? 'Check MONGO_URI, database availability, replica set and Atlas IP access.' :
    err.name === 'Error' && /^(A MongoDB|Platform email|Use at |Enter a new|Set MONGO_URI)/.test(err.message) ? err.message : err.name;
  console.error('Database startup failed:', hint);
  process.exit(1);
}

// Vercel imports this Express app; never start a listener or an in-memory cron there.
module.exports = app;
module.exports.startLocal = () => startLocal().catch(startupFailure);
if (require.main === module && !process.env.VERCEL) module.exports.startLocal();
