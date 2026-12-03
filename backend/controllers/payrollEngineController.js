// controllers/payrollEngineController.js
const PayrollCycle = require('../models/PayrollCycle');
const PayrollAttendance = require('../models/PayrollAttendance');
const { ensureAttendanceSnapshots } = require('./payrollController');
const PayrollRun = require('../models/PayrollRun');
const Payslip = require('../models/Payslip');
const Employee = require('../models/Employee');
const AuditLog = require('../models/AuditLog');
const { validationResult, param } = require('express-validator');

/* ========== helpers ========== */
const { normalizeStructure, computeFromNormalized, normalizePtState, structuresForMonth, earningsKeys,
  deductionKeys, groupedMoney } = require('../utils/payrollAmounts');
const PayrollLine = require('../models/PayrollLine');
const mongoose = require('mongoose');
const { fail } = require('../utils/workforce');

/* ========== validators ========== */
const computeVal = [param('cycleId').isMongoId()];
const runIdVal = [param('runId').isMongoId()];
const payslipIdVal = [param('id').isMongoId()];

/* ========== compute payroll run ========== */
const computeRun = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { tenantId, _id: userId } = req.user;
  const { cycleId } = req.params;

  const cycle = await PayrollCycle.findOne({ _id: cycleId, tenantId }).lean();
  if (!cycle) return res.status(404).json({ message: 'Cycle not found' });
  if (cycle.status !== 'Closed') return res.status(400).json({ message: 'Cycle must be Closed to compute payroll' });

  const result = await mongoose.connection.transaction(async () => {
    await ensureAttendanceSnapshots(tenantId, cycleId);
    const atts = await PayrollAttendance.find({ tenantId, cycleId })
      .populate('employeeId', 'name department designation location salary') // include salary for fallback
      .lean();
    if (!atts.length) fail(400, 'No payroll attendance snapshots in this cycle');

    const previous = await PayrollRun.findOne({ tenantId, cycleId });
    if (previous && await Payslip.countDocuments({ tenantId, runId: previous._id }) === atts.length) return { run: previous, count: atts.length };
    // Upsert run (unique per cycle)
    let run = await PayrollRun.findOneAndUpdate(
      { tenantId, cycleId },
      { $setOnInsert: { tenantId, cycleId, status: 'Computed', computedAt: new Date(), computedBy: userId } },
      { new: true, upsert: true }
    );

    // Pull Employees (for meta) and SalaryStructures effective mid-month
    const empIds = atts.map(a => a.employeeId?._id || a.employeeId).filter(Boolean).map(String);
    const empDocs = await Employee.find({ _id: { $in: empIds }, tenantId }, 'name department designation location salary').lean();
    const empMap = new Map(empDocs.map(e => [String(e._id), e]));

    // Fetch effective salary structures in bulk where possible
    const ssMap = await structuresForMonth(tenantId, empIds, cycle.year, cycle.month);
    const prepared = await PayrollLine.find({ tenantId, cycleId, payrollVersion: 2 }).lean();
    const lineMap = new Map(prepared.map(line => [String(line.employeeId), line]));

    const docs = [];
    for (const att of atts) {
      const eid = String(att.employeeId?._id || att.employeeId);
      const emp = empMap.get(eid) || att.employeeId || null;
      const ss  = ssMap.get(eid) || null;

      // Normalize structure from SalaryStructure (or Employee.salary fallback)
      const ns = normalizeStructure({ ss, employee: emp, defaultMonthlyBase: cycle.config?.defaultMonthlyBase });

      // If everything is still zero, we still create a visible payslip (gross/net zero),
      // but now you won’t see “all zeros” unless there’s truly no salary on record.
      const line = lineMap.get(eid);
      const calc = line ? {
        workingDays:att.workingDays, payableDays:att.payableDays, lopDays:att.lopDays, otHours:att.otHours,
        earnings:{ ...groupedMoney(line.earnings, earningsKeys, 'allowances'), gross:line.gross },
        deductions:{ ...groupedMoney(line.deductions, deductionKeys, 'others'), total:line.totalDeductions },
        netPay:line.net,
      } : computeFromNormalized({ att, emp, ns });

      docs.push({
        tenantId,
        runId: run._id,
        cycleId: cycle._id,
        employeeId: eid,
        ...calc,
        meta: {
          employeeName: emp?.name || '',
          department: emp?.department || '',
          designation: emp?.designation || '',
          location: emp?.location || '',
          ptState: normalizePtState(ns.ptState || emp?.location || ''),
          bank: ss?.bank || {},
        },
      });
    }

    if (docs.length) {
      await Payslip.bulkWrite(docs.map(payslip => ({
        updateOne: {
          filter: { tenantId, runId: run._id, employeeId: payslip.employeeId },
          update: { $set: payslip },
          upsert: true,
        },
      })));
    }

    await new AuditLog({
      tenantId,
      userId,
      action: 'computed payroll run',
      details: { runId: run._id, cycleId: cycle._id, count: docs.length },
    }).save();

    return { run, count:docs.length };
  });
  res.json(result);
};

/* ========== list payslips for run ========== */
const listPayslips = async (req, res) => {
  const { tenantId } = req.user;
  const { runId } = req.params;

  const run = await PayrollRun.findOne({ _id: runId, tenantId });
  if (!run) return res.status(404).json({ message: 'Run not found' });

  const rows = await Payslip.find({ tenantId, runId })
    .populate('employeeId', 'name email')
    .sort({ 'meta.employeeName': 1 })
    .lean();

  res.json(rows);
};

/* ========== export register CSV ========== */
const exportRegister = async (req, res) => {
  const { tenantId } = req.user;
  const { runId } = req.params;

  const run = await PayrollRun.findOne({ _id: runId, tenantId }).populate('cycleId');
  if (!run) return res.status(404).json({ message: 'Run not found' });

  const rows = await Payslip.find({ tenantId, runId }).populate('employeeId', 'name').lean();

  const header = [
    'EmpName','WorkingDays','PayableDays','LOP','OTHours',
    'Basic','HRA','Special','Allowances','Overtime','Gross',
    'PF','ESI','PT','TDS','Others','Deductions','NetPay',
  ];
  const csv = [
    header.join(','),
    ...rows.map(r => ([
      `"${(r.meta?.employeeName || r.employeeId?.name || '').replace(/"/g, '""')}"`,
      r.workingDays,
      r.payableDays,
      r.lopDays,
      r.otHours,
      r.earnings.basic,
      r.earnings.hra,
      r.earnings.special,
      r.earnings.allowances,
      r.earnings.overtime,
      r.earnings.gross,
      r.deductions.pf,
      r.deductions.esi,
      r.deductions.pt,
      r.deductions.tds,
      r.deductions.others,
      r.deductions.total,
      r.netPay,
    ].join(',')))
  ].join('\n');

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="payroll_register_${run.cycleId.year}_${String(run.cycleId.month).padStart(2,'0')}.csv"`);
  res.send(csv);
};

/* ========== payslip PDF (PDFKit with HTML fallback) ========== */
const payslipPdf = async (req, res) => {
  const { tenantId, role, employeeId } = req.user;
  const ownOnly = !['Admin', 'HR'].includes(role) && req.user.duty !== 'Payroll specialist';
  if (ownOnly && !employeeId) return res.status(404).json({ message: 'Payslip not found' });
  const { id } = req.params;

  const p = await Payslip.findOne({ _id: id, tenantId, ...(ownOnly && { employeeId }) })
    .populate('employeeId', 'name email')
    .populate('cycleId')
    .lean();
  if (!p) return res.status(404).json({ message: 'Payslip not found' });

  const PDFDocument = require('pdfkit');

  const doc = new PDFDocument({ size: 'A4', margin: 36 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="payslip_${p._id}.pdf"`);
  doc.pipe(res);

  doc.fontSize(16).text(`Payslip — ${p.cycleId.year}-${String(p.cycleId.month).padStart(2,'0')}`).moveDown(0.5);
  doc.fontSize(12).text(`${p.meta?.employeeName || p.employeeId?.name || ''}`);
  doc.fillColor('#666').text(`${p.meta.designation || ''} • ${p.meta.department || ''}`);
  doc.text(`${p.meta.location || ''}`).moveDown(0.5);
  doc.fillColor('#000').text(`Working: ${p.workingDays}   Payable: ${p.payableDays}   LOP: ${p.lopDays}   OT: ${p.otHours}h`).moveDown(0.75);

  const row = (l, r) => doc.fontSize(11).text(l, { continued: true }).text(String(r).padStart(12, ' '), { align: 'right' });

  doc.fontSize(13).text('Earnings', { underline: true }).moveDown(0.25);
  row('Basic', p.earnings.basic); row('HRA', p.earnings.hra);
  row('Special', p.earnings.special); row('Allowances', p.earnings.allowances);
  row('Overtime', p.earnings.overtime);
  row('Gross', p.earnings.gross); doc.moveDown(0.5);

  doc.fontSize(13).text('Deductions', { underline: true }).moveDown(0.25);
  row('PF', p.deductions.pf); row('ESI', p.deductions.esi); row('PT', p.deductions.pt);
  row('TDS', p.deductions.tds); row('Others', p.deductions.others);
  row('Total', p.deductions.total); doc.moveDown(0.75);

  doc.fontSize(14).text(`Net Pay: ₹ ${p.netPay}`);
  doc.end();
};

module.exports = {
  computeVal,
  runIdVal,
  payslipIdVal,
  computeRun,
  listPayslips,
  exportRegister,
  payslipPdf,
};
