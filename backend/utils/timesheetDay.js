const Sheet = require('../models/Timesheet');
const Unlock = require('../models/TimesheetUnlock');
const { weekOf, validateEntries } = require('./projectRules');
const { fail } = require('./workforce');

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: process.env.APP_TIMEZONE || 'Asia/Kolkata' });

async function requireOpenDay(tenantId, employeeId, date, session) {
  if (date > today()) fail(400, 'Cannot log future work');
  if (date === today()) return;
  const open = await Unlock.exists({ tenantId, employeeId, status: 'Approved', dates: date, openUntil: { $gt: new Date() } }).session(session);
  if (!open) fail(409, 'This day is locked. Send a change request to open it.');
}

const minutes = v => { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(v || ''); if (!m) fail(400, 'Enter a valid start and end time'); return m[1] * 60 + +m[2]; };
// An end time of 12:00 AM means midnight at the end of the day.
function span(start, end) {
  const from = minutes(start), to = minutes(end) || 1440;
  if (to <= from) fail(400, 'End time must be after start time');
  return { from, to, hours: Math.round((to - from) / 60 * 100) / 100 };
}
function checkOverlap(entries, day) {
  const spans = entries.filter(e => e.day === day && e.start).map(e => span(e.start, e.end)).sort((a, b) => a.from - b.from);
  if (spans.some((s, i) => i && s.from < spans[i - 1].to)) fail(400, 'Two entries have overlapping times');
}

// Reads, checks and writes one week document for a single open day.
async function changeDay(u, date, session, change) {
  const { weekStart, day } = weekOf(date);
  await requireOpenDay(u.tenantId, u.employeeId, date, session);
  let sheet = await Sheet.findOne({ tenantId: u.tenantId, employeeId: u.employeeId, weekStart }).session(session);
  const entries = change(sheet?.entries.map(e => e.toObject()) || [], day, sheet);
  checkOverlap(entries, day);
  if (entries.length > 100) fail(400, 'Maximum 100 entries per week');
  if (!sheet) sheet = new Sheet({ tenantId: u.tenantId, employeeId: u.employeeId, weekStart });
  Object.assign(sheet, { entries, totalHours: validateEntries(entries), status: 'Draft', approverId: null, rejectReason: '' });
  await sheet.save({ session });
  return sheet;
}
module.exports = { today, requireOpenDay, span, changeDay };
