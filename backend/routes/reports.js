// Company-wide reports. Company Admin only, always limited to the Admin's own company.
const router = require('express').Router();
const { authMiddleware, roleMiddleware } = require('../middlewares/auth');
const { fail } = require('../utils/workforce');
const send = require('../utils/reportFile');
const timesheets = require('../controllers/timesheetReport');
const model = name => require('../models/' + name);

const date = v => v ? new Date(v).toLocaleDateString('en-CA') : '';
const time = v => v ? new Date(v).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '';
// "Title:width" is a text column, "Title#width" a number column.
const cols = spec => spec.split('|').map(s => { const [, name, mark, width] = s.match(/^(.*)([:#])(\d+)$/); return [name, +width, mark === '#']; });
const table = (title, spec, rows, totals) => ({ title, columns: cols(spec), rows, totals });

// Each report gets { t: tenant filter, range: date filter, name(id), from, to }.
const reports = {
  employees: ['Employees', async ({ people, t }) => {
    const users = new Map((await model('User').find(t).select('role disabled').lean()).map(u => [String(u._id), u]));
    return table('Employees', 'Name:18|Email:24|Phone:12|Designation:16|Department:14|Location:12|Role:9|Login:8|Casual leave#8|Sick leave#8', people.map(p => {
      const u = users.get(String(p.userId));
      return [p.name, p.email, p.phone || '', p.designation, p.department, p.location, u?.role || '', !u ? 'None' : u.disabled ? 'Disabled' : 'Active', p.leaveBalance?.casual ?? 0, p.leaveBalance?.sick ?? 0];
    }));
  }],
  attendance: ['Attendance', async ({ t, range, name }) => table('Attendance', 'Date:11|Employee:20|Status:10|In:7|Out:7|Hours#8|Break min#8|Overtime min#9|Late:6|Method:8|Notes:24',
    (await model('Attendance').find({ ...t, date: range }).sort({ date: 1 }).lean())
      .map(a => [date(a.date), name(a.employeeId), a.status, time(a.clockIn), time(a.clockOut), a.hoursWorked || 0, a.breakMinutes || 0, a.overtimeMins || 0, a.isLate ? 'Yes' : '', a.method || '', a.notes || '']), [5, 6, 7])],
  leaves: ['Leaves', async ({ t, range, name }) => table('Leaves', 'Employee:20|Type:10|From:11|To:11|Days#7|Status:14|Reason:32|Decision note:24',
    (await model('Leave').find({ ...t, startDate: { $lte: range.$lte }, endDate: { $gte: range.$gte } }).sort({ startDate: 1 }).lean())
      .map(l => [name(l.employeeId), l.leaveType, date(l.startDate), date(l.endDate), l.chargedDays ?? '', l.status.replace('_', ' '), l.reason || '', l.decisionNote || '']))],
  payroll: ['Payroll', async ({ t, from, to, name }) => {
    const month = c => c.year + '-' + String(c.month).padStart(2, '0');
    const cycles = (await model('PayrollCycle').find(t).lean()).filter(c => month(c) >= from.slice(0, 7) && month(c) <= to.slice(0, 7));
    const byId = new Map(cycles.map(c => [String(c._id), c]));
    const lines = await model('PayrollLine').find({ ...t, cycleId: { $in: cycles.map(c => c._id) } }).lean();
    return table('Payroll', 'Month:9|Cycle:8|Employee:20|Present#8|Half days#8|Leave#7|Absent#7|OT min#8|Gross#11|Deductions#11|Net#11',
      lines.map(l => { const c = byId.get(String(l.cycleId)), s = l.stats || {};
        return [month(c), c.status, name(l.employeeId), s.presentDays || 0, s.halfDays || 0, s.leaveDays || 0, s.absentDays || 0, s.overtimeMins || 0, l.gross || 0, l.totalDeductions || 0, l.net || 0]; })
        .sort((a, b) => (a[0] + a[2]).localeCompare(b[0] + b[2])), [8, 9, 10]);
  }],
  payslips: ['Payslips', async ({ t, from, to, name }) => {
    const month = c => c.year + '-' + String(c.month).padStart(2, '0');
    const cycles = (await model('PayrollCycle').find(t).lean()).filter(c => month(c) >= from.slice(0, 7) && month(c) <= to.slice(0, 7));
    const byId = new Map(cycles.map(c => [String(c._id), c]));
    const slips = await model('Payslip').find({ ...t, cycleId: { $in: cycles.map(c => c._id) } }).select('-meta.bank').lean();
    return table('Payslips', 'Month:9|Employee:20|Payable days#8|LOP#6|Basic#10|HRA#9|Gross#10|PF#8|ESI#8|PT#7|TDS#8|Deductions#10|Net pay#11',
      slips.map(p => { const e = p.earnings || {}, d = p.deductions || {};
        return [month(byId.get(String(p.cycleId))), name(p.employeeId), p.payableDays || 0, p.lopDays || 0, e.basic || 0, e.hra || 0, e.gross || 0, d.pf || 0, d.esi || 0, d.pt || 0, d.tds || 0, d.total || 0, p.netPay || 0]; }), [4, 5, 6, 7, 8, 9, 10, 11, 12]);
  }],
  requests: ['Attendance requests', async ({ t, range, name }) => table('Attendance requests', 'Date:11|Employee:20|Kind:16|Status:10|Reason:36|Decision note:30',
    (await model('WorkRequest').find({ ...t, date: range }).sort({ date: 1 }).lean()).map(r => [date(r.date), name(r.employeeId), r.kind, r.status, r.reason || '', r.decisionNote || '']))],
  holidays: ['Holidays', async ({ t, range }) => table('Holidays', 'Date:11|Holiday:30|Location:20|Optional:9',
    (await model('Holiday').find({ ...t, date: range }).sort({ date: 1 }).lean()).map(h => [date(h.date), h.name, h.location || 'All', h.isOptional ? 'Yes' : 'No']))],
  jobs: ['Job openings', async ({ t }) => table('Job openings', 'Title:30|Code:10|Team:16|Location:18|Type:12|Status:10|Created:11',
    (await model('Job').find(t).sort({ createdAt: -1 }).lean()).map(j => [j.title, j.code || '', j.team || '', j.workLocation || '', j.employmentType || '', j.status, date(j.createdAt)]))],
  candidates: ['Candidates', async ({ t, range }) => {
    const jobs = new Map((await model('Job').find(t).select('title').lean()).map(j => [String(j._id), j.title]));
    return table('Candidates', 'Applied:11|Name:20|Email:26|Phone:13|Position:22|Stage:10|Source:10|Rating#7',
      (await model('Candidate').find({ ...t, createdAt: range }).sort({ createdAt: 1 }).lean())
        .map(c => [date(c.createdAt), c.name, c.email || '', c.phone || '', jobs.get(String(c.jobId)) || 'General', c.stage, c.source || '', c.rating || 0]));
  }],
  cases: ['Service and expense requests', async ({ t, range, name }) => table('Service and expense requests', 'Raised:11|Employee:20|Category:14|Subject:32|Status:12|Amount#10|Spent on:11',
    (await model('ServiceCase').find({ ...t, createdAt: range }).sort({ createdAt: 1 }).lean())
      .map(c => [date(c.createdAt), name(c.employeeId), c.category, c.subject, c.status, (c.amountPaise || 0) / 100, date(c.spentOn)]), [5])],
  exits: ['Exit clearance', async ({ t, name }) => table('Exit clearance', 'Employee:22|Last day:11|Status:14|Steps cleared:28|Steps pending:28',
    (await model('ExitClearance').find(t).lean()).map(x => [name(x.employeeId), date(x.lastDay), x.status, x.steps.filter(s => s.at).map(s => s.name).join(', '), x.steps.filter(s => !s.at).map(s => s.name).join(', ')]))],
  reviews: ['Performance reviews', async ({ t, name }) => {
    const cycles = new Map((await model('ReviewCycle').find(t).select('name').lean()).map(c => [String(c._id), c.name]));
    return table('Performance reviews', 'Cycle:24|Employee:24|Status:18|Final rating#10',
      (await model('Review').find(t).lean()).map(r => [cycles.get(String(r.cycleId)) || '', name(r.employeeId), String(r.status).replace(/_/g, ' '), r.finalRating ?? '']));
  }],
  goals: ['Goals', async ({ t, name }) => table('Goals', 'Owner:20|Scope:10|Goal:36|Status:9|Progress %#9|Weight#8|Due:11',
    (await model('Goal').find(t).lean()).map(g => [g.ownerType === 'Employee' ? name(g.ownerId) : '', g.ownerType, g.title, g.status, g.progress || 0, g.weight || 0, date(g.endDate)]))],
  audit: ['Audit log', async ({ t, range }) => {
    const users = new Map((await model('User').find(t).select('name').lean()).map(u => [String(u._id), u.name]));
    const rows = await model('AuditLog').find({ ...t, createdAt: range }).sort({ createdAt: -1 }).limit(20000).lean();
    return table(rows.length === 20000 ? 'Audit log (latest 20000)' : 'Audit log', 'Date:11|Time:7|User:24|Action:60', rows.map(r => [date(r.createdAt), time(r.createdAt), users.get(String(r.userId)) || '', r.action]));
  }],
};
const work = { timesheets: ['Timesheets and summaries', ['detail', 'employee', 'project', 'task']], assignments: ['Projects and assignments', ['assignments']] };

router.use(authMiddleware, roleMiddleware(['Admin']));
router.get('/', (_req, res) => res.json(Object.entries({ ...reports, ...work }).map(([key, [title]]) => ({ key, title }))));
router.get('/:key', async (req, res) => {
  const { key } = req.params, { from, to, format } = req.query;
  if (key !== 'all' && !Object.hasOwn(reports, key) && !Object.hasOwn(work, key)) fail(404, 'Unknown report');
  if (!['xlsx', 'pdf'].includes(format)) fail(400, 'Choose Excel or PDF');
  const valid = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v));
  if (!valid(from) || !valid(to) || from > to || Date.parse(to) - Date.parse(from) > 366 * 86400000) fail(400, 'Choose a period of up to one year');
  const t = { tenantId: req.user.tenantId };
  const people = await model('Employee').find(t).sort({ name: 1 }).lean();
  const names = new Map(people.map(p => [String(p._id), p.name]));
  const context = { t, from, to, people, name: id => names.get(String(id)) || '',
    range: { $gte: new Date(from + 'T00:00:00'), $lte: new Date(to + 'T23:59:59.999') } };
  const keys = key === 'all' ? [...Object.keys(reports), ...Object.keys(work)] : [key];
  const tables = [];
  let timesheetData;
  for (const k of keys) {
    if (reports[k]) tables.push(await reports[k][1](context));
    else {
      timesheetData ||= await timesheets.collect(req.user, { from, to });
      tables.push(...timesheets.tablesFor(timesheetData, work[k][1]));
    }
  }
  await model('AuditLog').create({ ...t, userId: req.user._id, action: 'downloaded company report', details: { report: key, format, from, to } });
  res.attachment(`company-${key}-${from}-to-${to}.${format}`);
  await send(res, format, tables, `Period: ${from} to ${to}`);
});
module.exports = router;
