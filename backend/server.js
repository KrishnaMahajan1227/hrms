// server.js
const express = require('express');
const mongoose = require('mongoose');
mongoose.set('transactionAsyncLocalStorage', true);
require('dotenv').config({ quiet: true });
process.env.TZ ||= 'Asia/Kolkata';
const cors = require('cors');
const cron = require('node-cron');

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

// ---------- Health ----------
app.get('/api', (req, res) => {
  res.json({ message: 'HR ERP API is running' });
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
app.use('/api/jobs', jobsRoutes);
app.use('/api/candidates', candidatesRoutes);
app.use('/api/onboarding', onboardingRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/offers', offersRoutes);
app.use('/api/holidays', holidaysRoutes);
app.use('/api/shifts', shiftsRoutes);
app.use('/api/payroll', require('./routes/payroll'));
app.use('/api/performance', require('./routes/performance'));


if (process.env.NODE_ENV === 'production') {
  const path = require('node:path');
  const dist = path.resolve(__dirname, '../frontend/dist');
  app.use((_req,res,next)=>{res.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");next();});
  app.use(express.static(dist, { index: false }));
  app.get(/^(?!\/api(?:\/|$)).*/, (req, res, next) => {
    if (path.extname(req.path) || !req.accepts('html')) return next();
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
  if (err.code === 11000) {
    return res.status(409).json({ message: 'A record with those details already exists' });
  }
  const status = err.status || 500;
  if (status >= 500) console.error('Request failed:', err.name);
  res.status(status).json({ message: status >= 500 ? 'Server error' : err.message });
});

// ---------- DB & Server ----------
const MONGO_URI = process.env.MONGO_URI;

if (!MONGO_URI || !process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('Set MONGO_URI and a JWT_SECRET of at least 32 characters.');
  process.exit(1);
}

mongoose
  .connect(MONGO_URI, { serverSelectionTimeoutMS: 10000 })
  .then(async () => {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    if (!hello.setName && hello.msg !== 'isdbgrid') throw new Error('A MongoDB replica set is required for transactional approvals');
    await Promise.all(Object.values(mongoose.models).map(model => model.init()));
    // Upgrade the original global name index after its tenant-scoped replacement is ready.
    for (const model of [mongoose.model('Department'),mongoose.model('Designation'),mongoose.model('Location')]) {
      const indexes=await model.collection.indexes();
      if(indexes.some(i=>i.unique && i.name==='tenantId_1_name_1') && indexes.some(i=>i.unique && i.name==='name_1')){
        try{await model.collection.dropIndex('name_1');}catch(err){if(err.code!==27) throw err;}
      }
    }
    await require('./utils/platform').initializeCompanies();
    console.log('MongoDB connected');

    // ----- Daily auto-mark Absent/On-Leave at 23:59 Asia/Kolkata -----
    cron.schedule(
      '59 23 * * *',
      async () => {
        try {
          await markDaily(new Date());
          console.log('[Cron] Attendance auto-mark complete');
        } catch (e) {
          console.error('[Cron] Attendance auto-mark failed', e);
        }
      },
      { timezone: 'Asia/Kolkata' }
    );
    // ------------------------------------------------------------------

    const PORT = process.env.PORT || 5000;
    app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
  })
  .catch((err) => {
    console.error('Database startup failed:', err.message.includes('transactional approvals') ? err.message : err.name);
    process.exit(1);
  });
