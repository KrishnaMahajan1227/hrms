const { companyWeeklyOffs } = require('../utils/weeklyOff');
const mongoose = require('mongoose');
const { fail } = require('../utils/workforce');
const { normalizeStructure, computeFromNormalized, structuresForMonth, earningsKeys, deductionKeys, round2 } = require('../utils/payrollAmounts');
const { body, query, param, validationResult } = require('express-validator');
const PayrollCycle = require('../models/PayrollCycle');
const PayrollLine = require('../models/PayrollLine'); // your existing payroll line model
const PayrollRun = require('../models/PayrollRun');
const Payslip = require('../models/Payslip');
const PayrollAttendance = require('../models/PayrollAttendance');
const Attendance = require('../models/Attendance');
const Employee = require('../models/Employee');
const Holiday = require('../models/Holiday');
const Exit = require('../models/ExitClearance');

// ----------------- Validators -----------------
const openCycleVal = [
  body('month').isInt({ min: 1, max: 12 }).withMessage('Valid month 1-12 required'),
  body('year').isInt({ min: 2000 }).withMessage('Valid year required'),
  body('config').optional().isObject(),
];
const anomaliesVal = [
  query('month').isInt({ min: 1, max: 12 }),
  query('year').isInt({ min: 2000 }),
];
const updateLineVal = [
  param('id').isMongoId(),
  body('earnings').optional().isArray(),
  body('deductions').optional().isArray(),
  body('monthlyBase').optional().isNumeric(),
  body('notes').optional().isString(),
];

const ensure = (res, errors) => {
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
};

// ----------------- Helpers -----------------
const ymd0 = d => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
const firstOfMonth = (y, m) => new Date(y, m - 1, 1, 0, 0, 0, 0);
const lastOfMonth  = (y, m) => new Date(y, m, 0, 23, 59, 59, 999);
const sum = arr => arr.reduce((a,b)=>a+Number(b||0),0);

async function holidaySet(tenantId, from, to, location='') {
  const rows = await Holiday.find({ tenantId, isOptional: { $ne: true }, date: { $gte: ymd0(from), $lte: ymd0(to) } }).lean();
  const set = new Set();
  for (const h of rows) {
    const key = ymd0(new Date(h.date)).getTime();
    if (!h.location || h.location === location) set.add(key);
  }
  return set;
}
function countWorkdays(from, to, holSet, weeklyOffs) {
  let c=0;
  const cur = ymd0(from), end=ymd0(to);
  while (cur <= end) {
    const dow = cur.getDay();
    if (!weeklyOffs.includes(dow) && !holSet.has(cur.getTime())) c++;
    cur.setDate(cur.getDate()+1);
  }
  return c;
}

/**
 * Try very hard to get a monthly base salary for an employee.
 * Order:
 *  - employee.salary.monthlyBase (object)
 *  - employee.ctcMonthly / employee.monthlySalary / employee.salary (number)
 *  - cycle.config.defaultMonthlyBase
 */
function getMonthlyBase(emp, config) {
  const tries = [
    emp?.salary?.monthlyBase,
    emp?.ctcMonthly,
    emp?.monthlySalary,
    typeof emp?.salary === 'number' ? emp.salary : undefined,
    config?.defaultMonthlyBase,
  ];
  for (const v of tries) {
    if (typeof v === 'number' && !Number.isNaN(v) && v > 0) return Number(v);
  }
  return 0;
}

/**
 * Calculate stats from attendance for the month.
 * returns: { presentDays, halfDays, leaveDays, absentDays, isLateCount, overtimeMins, totalHours, payableDays, monthWorkdays }
 */
function calcStats(attRows, halfDayFactor, monthWorkdays, paidStatuses) {
  const s = {
    presentDays: 0,
    halfDays: 0,
    leaveDays: 0,
    absentDays: 0,
    isLateCount: 0,
    overtimeMins: 0,
    totalHours: 0,
  };
  for (const r of attRows) {
    if (r.status === 'Present') s.presentDays += 1;
    else if (r.status === 'Half-Day') s.halfDays += 1;
    else if (r.status === 'On-Leave') s.leaveDays += 1;
    else if (r.status === 'Absent') s.absentDays += 1;
    if (r.isLate) s.isLateCount += 1;
    s.overtimeMins += Number(r.overtimeMins || 0);
    s.totalHours += Number(r.hoursWorked || 0);
  }

  const payable = s.presentDays
    + (halfDayFactor * s.halfDays)
    + (Array.isArray(paidStatuses) && paidStatuses.includes('On-Leave') ? s.leaveDays : 0);

  return { ...s, payableDays: payable, monthWorkdays };
}

async function buildLines({ tenantId, cycle }) {
  const { month, year, config } = cycle;
  const from = firstOfMonth(year, month);
  const to   = lastOfMonth(year, month);

  const workdaysByLocation = new Map();
  const weeklyOffs = await companyWeeklyOffs(tenantId);

  const exits = await Exit.find({ tenantId, status:'Completed', lastDay:{ $lte:to } }).select('employeeId lastDay').lean();
  const ended = exits.filter(exit => exit.lastDay < from).map(exit => exit.employeeId);
  const cutoffs = new Map(exits.map(exit => [String(exit.employeeId), exit.lastDay]));
  if (ended.length) await PayrollLine.deleteMany({ tenantId, cycleId:cycle._id, employeeId:{ $in:ended } });
  const emps = await Employee.find({ tenantId, _id:{ $nin:ended } })
    .select('name email department designation location salary ctcMonthly monthlySalary')
    .lean();

  const att = await Attendance.find({
    tenantId, date: { $gte: ymd0(from), $lte: ymd0(to) },
  }).select('employeeId date status isLate overtimeMins hoursWorked').lean();

  const attByEmp = new Map();
  for (const r of att) {
    const k = String(r.employeeId);
    if (!attByEmp.has(k)) attByEmp.set(k, []);
    attByEmp.get(k).push(r);
  }

  const structures = await structuresForMonth(tenantId, emps.map(emp => emp._id), year, month);
  const existing = await PayrollLine.find({ tenantId, cycleId: cycle._id, $or: [{ adjusted:true },
    { payrollVersion: { $exists:false }, $expr: { $gt:['$updatedAt','$createdAt'] } }] }).lean();
  const adjustments = new Map(existing.map(line => [String(line.employeeId), line]));
  const docs = [];
  for (const emp of emps) {
    const location = emp.location || '';
    if (!workdaysByLocation.has(location)) {
      workdaysByLocation.set(location, countWorkdays(from, to, await holidaySet(tenantId, from, to, location), weeklyOffs));
    }
    const monthWorkdays = workdaysByLocation.get(location);
    const cutoff = cutoffs.get(String(emp._id));
    const aRows = (attByEmp.get(String(emp._id)) || []).filter(row => !cutoff || row.date<=cutoff);
    const stats = calcStats(aRows, config.halfDayFactor, monthWorkdays, config.paidStatuses);

    const ss = structures.get(String(emp._id));
    const monthlyBase = ss?.baseMonthly || getMonthlyBase(emp, config);
    const ns = normalizeStructure({ ss, employee:emp, defaultMonthlyBase:monthlyBase });
    if (!ss?.otRatePerHour && config.overtimePerMinute > 0) ns.otRatePerHour = config.overtimePerMinute * 60;
    const money = computeFromNormalized({ emp, ns, att:{ workingDays:monthWorkdays, payableDays:stats.payableDays, otHours:stats.overtimeMins/60 } });
    const labels = { BASIC:'Basic', SPECIAL:'Special', ALLOW:'Allowances', OT:'Overtime', OTH:'Others' };
    const components = (keys, amounts) => Object.entries(keys).map(([code, key]) => ({ code, label:labels[code] || code, amount:amounts[key] }));
    const prior = adjustments.get(String(emp._id));
    docs.push({ tenantId, cycleId:cycle._id, employeeId:emp._id, stats, payrollVersion:2,
      monthlyBase:prior?.monthlyBase ?? monthlyBase, earnings:prior?.earnings || components(earningsKeys,money.earnings),
      deductions:prior?.deductions || components(deductionKeys,money.deductions), gross:prior?.gross ?? money.earnings.gross,
      totalDeductions:prior?.totalDeductions ?? money.deductions.total, net:prior?.net ?? money.netPay,
      notes:prior?.notes || '', adjusted:!!prior, locked:false });
  }
  if (docs.length) await PayrollLine.bulkWrite(docs.map(row => ({ updateOne:{
    filter:{ tenantId, cycleId:cycle._id, employeeId:row.employeeId }, update:{ $set:row }, upsert:true,
  } })));

  const totals = docs.reduce((acc, r) => ({
    employees: acc.employees + 1,
    gross: acc.gross + r.gross,
    deductions: acc.deductions + r.totalDeductions,
    net: acc.net + r.net,
  }), { employees: 0, gross: 0, deductions: 0, net: 0 });

  return totals;
}

// ----------------- Open Cycle -----------------
const openCycle = async (req, res) => {
  const v = ensure(res, validationResult(req)); if (v) return;
  const { tenantId, _id: userId } = req.user;
  const { month, year, config = {} } = req.body;

  const cfg = {
    defaultMonthlyBase: Number(config.defaultMonthlyBase || 0),
    overtimePerMinute: Number(config.overtimePerMinute || 0),
    latePenaltyPerOccur: Number(config.latePenaltyPerOccur || 0),
    lopStrategy: ['perDay','proRate'].includes(config.lopStrategy) ? config.lopStrategy : 'proRate',
    halfDayFactor: Number(config.halfDayFactor || 0.5),
    paidStatuses: Array.isArray(config.paidStatuses) ? config.paidStatuses : ['On-Leave'],
  };

  const result = await mongoose.connection.transaction(async () => {
    let cycle = await PayrollCycle.findOne({ tenantId, month, year });
    if (cycle) return { cycle, created:false };
    cycle = await PayrollCycle.create({ tenantId, month, year, config:cfg, openedBy:userId, status:'Open' });
    cycle.totals = await buildLines({ tenantId, cycle });
    await cycle.save();
    return { cycle, created:true };
  });
  res.status(result.created ? 201 : 200).json({ cycle:result.cycle, totals:result.cycle.totals });
};

// ----------------- List cycles -----------------
const listCycles = async (req, res) => {
  const { tenantId } = req.user;
  const [cycles, runs] = await Promise.all([
    PayrollCycle.find({ tenantId }).sort({ year: -1, month: -1 }).lean(),
    PayrollRun.find({ tenantId }).select('_id cycleId').lean(),
  ]);
  const runIds = new Map(runs.map(run => [String(run.cycleId), run._id]));
  res.json(cycles.map(cycle => ({ ...cycle, runId: runIds.get(String(cycle._id)) || null })));
};

// ----------------- Summary -----------------
const getSummary = async (req, res) => {
  const { tenantId } = req.user;
  const { id } = req.params;

  const cycle = await PayrollCycle.findOne({ _id: id, tenantId });
  if (!cycle) return res.status(404).json({ message: 'Cycle not found' });

  const lines = await PayrollLine.find({ tenantId, cycleId: id })
    .populate('employeeId', 'name email department designation location')
    .sort({ 'employeeId.name': 1 });

  res.json({ cycle, lines, rows: lines.map(line => ({
    ...attendanceSnapshot(line), name: line.employeeId?.name || '',
  })) });
};

// ----------------- Rebuild lines (on demand) -----------------
const rebuildLines = async (req, res) => {
  const { tenantId } = req.user;
  const { id } = req.params;

  const cycle = await mongoose.connection.transaction(async () => {
    const doc = await PayrollCycle.findOne({ _id:id, tenantId });
    if (!doc) fail(404, 'Cycle not found');
    if (doc.status === 'Closed') fail(409, 'Closed cycle cannot be rebuilt');
    doc.totals = await buildLines({ tenantId, cycle:doc });
    await doc.save();
    return doc;
  });
  const lines = await PayrollLine.find({ tenantId, cycleId:id }).populate('employeeId','name email department designation location');

  res.json({ cycle, lines, rows: lines.map(line => ({
    ...attendanceSnapshot(line), name: line.employeeId?.name || '',
  })) });
};

// ----------------- Update one line -----------------
const updateLine = async (req, res) => {
  const v = ensure(res, validationResult(req)); if (v) return;
  const { tenantId } = req.user;
  const { id } = req.params;
  const { earnings, deductions, monthlyBase, notes } = req.body;

  const line = await mongoose.connection.transaction(async () => {
    const line = await PayrollLine.findOne({ _id: id, tenantId });
    if (!line) fail(404,'Line not found');
    if (line.locked) fail(409,'Line is locked (cycle closed)');

    const prior = { gross:line.gross, totalDeductions:line.totalDeductions, net:line.net };
    if (Array.isArray(earnings)) line.earnings = earnings.map(x => ({ code: x.code, label: x.label, amount: Number(x.amount || 0) }));
    if (Array.isArray(deductions)) line.deductions = deductions.map(x => ({ code: x.code, label: x.label, amount: Number(x.amount || 0) }));
    if (typeof monthlyBase === 'number') line.monthlyBase = Number(monthlyBase);
    if (typeof notes === 'string') line.notes = notes;

    line.gross = round2(sum(line.earnings.map(x=>x.amount)));
    line.totalDeductions = round2(sum(line.deductions.map(x=>x.amount)));
    line.net = round2(line.gross - line.totalDeductions);
    line.payrollVersion = 2;
    line.adjusted = true;

    await line.save();
    await PayrollCycle.updateOne({ _id:line.cycleId, tenantId, status:'Open' }, { $inc:{
      'totals.gross':round2(line.gross-prior.gross), 'totals.deductions':round2(line.totalDeductions-prior.totalDeductions),
      'totals.net':round2(line.net-prior.net),
    } });
    return line;
  });
  res.json(line);
};

function attendanceSnapshot(line) {
  const stats = line.stats || {};
  return {
    employeeId: line.employeeId?._id || line.employeeId,
    workingDays: stats.monthWorkdays || 0,
    presentDays: stats.presentDays || 0,
    halfDays: stats.halfDays || 0,
    leaveDays: stats.leaveDays || 0,
    absents: stats.absentDays || 0,
    lateCount: stats.isLateCount || 0,
    otHours: (stats.overtimeMins || 0) / 60,
    payableDays: stats.payableDays || 0,
    lopDays: Math.max(0, (stats.monthWorkdays || 0) - (stats.payableDays || 0)),
  };
}

async function ensureAttendanceSnapshots(tenantId, cycleId) {
  const lines = await PayrollLine.find({ tenantId, cycleId }).lean();
  if (!lines.length) return 0;
  await PayrollAttendance.bulkWrite(lines.map(line => ({
    updateOne: {
      filter: { tenantId, cycleId, employeeId: line.employeeId },
      update: { $setOnInsert: attendanceSnapshot(line) },
      upsert: true,
    },
  })));
  return lines.length;
}

// ----------------- Close cycle -----------------
const closeCycle = async (req, res) => {
  const { tenantId, _id: userId } = req.user;
  const { id } = req.params;

  const result = await mongoose.connection.transaction(async () => {
    const cycle = await PayrollCycle.findOne({ _id:id, tenantId });
    if (!cycle) fail(404, 'Cycle not found');
    if (cycle.status !== 'Closed') {
      cycle.totals = await buildLines({ tenantId, cycle });
      if (!cycle.totals.employees) fail(400, 'The cycle has no employee payroll lines');
      cycle.status = 'Closed';
      cycle.closedBy = userId;
      await cycle.save();
      await PayrollLine.updateMany({ tenantId, cycleId:id }, { $set:{ locked:true } });
    }
    const count = await ensureAttendanceSnapshots(tenantId, id);
    return { message:'Cycle closed', cycleId:id, cycle, count };
  });
  res.json(result);
};

// ----------------- Export CSV (token via axios) -----------------
const exportCSV = async (req, res) => {
  const { tenantId, employeeId: me, role } = req.user;
  const { id } = req.params;

  const cycle = await PayrollCycle.findOne({ _id: id, tenantId });
  if (!cycle) return res.status(404).json({ message: 'Cycle not found' });

  const mine = (role !== 'Admin' && role !== 'HR' && req.user.duty !== 'Payroll specialist') || req.query.mine === 'true';
  const q = { tenantId, cycleId: id };
  if (mine) {
    if (!me || cycle.status !== 'Closed') return res.status(404).json({ message: 'Payslip not found' });
    q.employeeId = me;
    if (!await PayrollLine.exists(q)) return res.status(404).json({ message: 'Payslip not found' });
  }

  const lines = await PayrollLine.find(q).populate('employeeId', 'name email department designation');
  const computed = mine && await Payslip.findOne(q).sort({ updatedAt: -1 }).lean();
  const rows = [];
  rows.push(['Employee','Email','Gross','Deductions','Net','Present','HalfDays','Leave','Absent','OT (mins)','Late']);

  for (const l of lines) {
    rows.push([
      l.employeeId?.name || '',
      l.employeeId?.email || '',
      computed?.earnings?.gross ?? l.gross,
      computed?.deductions?.total ?? l.totalDeductions,
      computed?.netPay ?? l.net,
      l.stats?.presentDays ?? 0,
      l.stats?.halfDays ?? 0,
      l.stats?.leaveDays ?? 0,
      l.stats?.absentDays ?? 0,
      l.stats?.overtimeMins ?? 0,
      l.stats?.isLateCount ?? 0,
    ]);
  }

  const csv = rows.map(r => r.join(',')).join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="payroll_${cycle.year}_${cycle.month}.csv"`);
  res.send(csv);
};

// ----------------- Export PDF (token via axios) -----------------
const exportPDF = async (req, res) => {
  const { tenantId, employeeId: me, role } = req.user;
  const { id } = req.params;

  const cycle = await PayrollCycle.findOne({ _id: id, tenantId });
  if (!cycle) return res.status(404).json({ message: 'Cycle not found' });

  const mine = (role !== 'Admin' && role !== 'HR' && req.user.duty !== 'Payroll specialist') || req.query.mine === 'true';
  const q = { tenantId, cycleId: id };
  if (mine) {
    if (!me || cycle.status !== 'Closed') return res.status(404).json({ message: 'Payslip not found' });
    q.employeeId = me;
    if (!await PayrollLine.exists(q)) return res.status(404).json({ message: 'Payslip not found' });
  }

  let PDFDocument;
  try { PDFDocument = require('pdfkit'); }
  catch { return res.status(500).json({ message: 'Install pdfkit: npm i pdfkit' }); }

  const lines = await PayrollLine.find(q)
    .populate('employeeId', 'name email department designation location');

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="payslips_${cycle.year}_${cycle.month}.pdf"`);

  const doc = new PDFDocument({ autoFirstPage: false });
  doc.pipe(res);

  lines.forEach(l => {
    doc.addPage({ size: 'A4', margin: 40 });
    doc.fontSize(18).text('PAYSLIP', { align: 'center' });
    doc.moveDown(0.5);
    doc.fontSize(10).text(`Month: ${cycle.month}/${cycle.year}`, { align: 'center' });

    doc.moveDown(1);
    doc.fontSize(12).text(`${l.employeeId?.name || ''}`, { continued: true }).fontSize(10)
      .text(`  •  ${l.employeeId?.designation || ''} • ${l.employeeId?.department || ''}`);
    doc.text(`${l.employeeId?.email || ''}${l.employeeId?.location ? ' • ' + l.employeeId.location : ''}`);

    doc.moveDown(0.8);
    doc.fontSize(11).text('Attendance', { underline: true });
    const s = l.stats || {};
    doc.fontSize(10)
      .text(`Workdays: ${s.monthWorkdays ?? 0}`)
      .text(`Payable: ${s.payableDays ?? 0}  •  Present: ${s.presentDays ?? 0}  •  Half: ${s.halfDays ?? 0}  •  Leave: ${s.leaveDays ?? 0}  •  Absent: ${s.absentDays ?? 0}`)
      .text(`Late: ${s.isLateCount ?? 0}  •  OT (mins): ${s.overtimeMins ?? 0}`);

    const e = {
      basic: l.earnings?.find(x=>x.code==='BASIC')?.amount || 0,
      hra: l.earnings?.find(x=>x.code==='HRA')?.amount || 0,
      special: l.earnings?.find(x=>x.code==='SPECIAL')?.amount || 0,
      allow: l.earnings?.find(x=>x.code==='ALLOW')?.amount || 0,
      ot: l.earnings?.find(x=>x.code==='OT')?.amount || 0,
    };
    const d = {
      pf: l.deductions?.find(x=>x.code==='PF')?.amount || 0,
      esi: l.deductions?.find(x=>x.code==='ESI')?.amount || 0,
      pt: l.deductions?.find(x=>x.code==='PT')?.amount || 0,
      tds: l.deductions?.find(x=>x.code==='TDS')?.amount || 0,
      oth: l.deductions?.find(x=>x.code==='OTH')?.amount || 0,
    };

    doc.moveDown(0.8);
    doc.fontSize(11).text('Earnings', { underline: true });
    doc.fontSize(10)
      .text(`Basic: ${e.basic}`)
      .text(`HRA: ${e.hra}`)
      .text(`Special: ${e.special}`)
      .text(`Allowances: ${e.allow}`)
      .text(`Overtime: ${e.ot}`)
      .text(`Gross: ${l.gross}`);

    doc.moveDown(0.6);
    doc.fontSize(11).text('Deductions', { underline: true });
    doc.fontSize(10)
      .text(`PF: ${d.pf}`)
      .text(`ESI: ${d.esi}`)
      .text(`PT: ${d.pt}`)
      .text(`TDS: ${d.tds}`)
      .text(`Others: ${d.oth}`)
      .text(`Total: ${l.totalDeductions}`);

    doc.moveDown(0.6);
    doc.fontSize(12).text(`Net Pay: ${l.net}`, { underline: true });
    if (l.notes) {
      doc.moveDown(0.6);
      doc.fontSize(10).text(`Notes: ${l.notes}`);
    }
  });

  doc.end();
};

// ----------------- Anomalies -----------------
const anomalies = async (req, res) => {
  const v = ensure(res, validationResult(req)); if (v) return;
  const { tenantId } = req.user;
  const { month, year } = req.query;

  const from = firstOfMonth(Number(year), Number(month));
  const to = lastOfMonth(Number(year), Number(month));

  const rows = await Attendance.find({
    tenantId,
    date: { $gte: ymd0(from), $lte: ymd0(to) },
  }).select('employeeId date hoursWorked status clockIn clockOut').lean();

  const bad = [];
  for (const r of rows) {
    if (r.hoursWorked < 0 || r.hoursWorked > 24) bad.push({ ...r, reason: 'Invalid hours' });
    if (r.clockIn && !r.clockOut && ymd0(new Date(r.date)) < ymd0(new Date())) {
      bad.push({ ...r, reason: 'Open punch (no clock-out)' });
    }
    if (!r.clockIn && !r.clockOut && (r.status === 'Present' || r.status === 'Half-Day')) {
      bad.push({ ...r, reason: 'Present without punches' });
    }
  }
  res.json(bad);
};

// ----------------- My lines -----------------
const myLines = async (req, res) => {
  const { tenantId, employeeId } = req.user || {};
  if (!employeeId) return res.status(401).json({ message: 'Unauthorized' });

  const lines = await PayrollLine.find({ tenantId, employeeId })
    .populate('cycleId', 'month year status')
    .sort({ createdAt: -1 });

  const computed = await Payslip.find({ tenantId, employeeId })
    .select('cycleId earnings.gross deductions.total netPay')
    .populate('cycleId', 'month year status')
    .sort({ updatedAt: -1 })
    .lean();
  const byCycle = new Map();
  for (const slip of computed) {
    if (slip.cycleId?.status !== 'Closed') continue;
    const key = String(slip.cycleId._id);
    if (!byCycle.has(key)) byCycle.set(key, {
      _id: slip._id, payslipId: slip._id, cycleId: slip.cycleId,
      gross: slip.earnings.gross, totalDeductions: slip.deductions.total, net: slip.netPay,
    });
  }
  for (const line of lines) {
    if (line.cycleId?.status !== 'Closed') continue;
    const key = String(line.cycleId._id);
    if (!byCycle.has(key)) byCycle.set(key, line);
  }
  res.json([...byCycle.values()].sort((a, b) =>
    b.cycleId.year - a.cycleId.year || b.cycleId.month - a.cycleId.month
  ));
};

module.exports = {
  openCycleVal,
  anomaliesVal,
  updateLineVal,

  openCycle,
  listCycles,
  getSummary,
  rebuildLines,
  updateLine,
  closeCycle,
  ensureAttendanceSnapshots,

  exportCSV,
  exportPDF,

  anomalies,
  myLines,
};
