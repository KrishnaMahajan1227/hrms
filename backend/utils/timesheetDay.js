const Sheet = require('../models/Timesheet');
const Unlock = require('../models/TimesheetUnlock');
const { weekOf, validateEntries, isBreakRow } = require('./projectRules');
const { netDay, overlaps, dropStaleBilling } = require('./breaks');
const { fail } = require('./workforce');
const { startWorkedTasks } = require('./progress');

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
// Work may run across a break (the break is taken off its hours), but two work
// rows or two breaks cannot share the same time.
function checkOverlap(entries, day) {
  const rows = entries.filter(e => e.day === day && e.start);
  rows.forEach(e => span(e.start, e.end));
  for (const [i, a] of rows.entries()) for (const b of rows.slice(i + 1)) {
    if (isBreakRow(a) === isBreakRow(b) && overlaps(a, b)) fail(400, 'Two entries have overlapping times');
  }
}

// Reads, checks and writes one week document for a single open day.
async function changeDay(u, date, session, change) {
  const { weekStart, day } = weekOf(date);
  await requireOpenDay(u.tenantId, u.employeeId, date, session);
  let sheet = await Sheet.findOne({ tenantId: u.tenantId, employeeId: u.employeeId, weekStart }).session(session);
  if (sheet?.status === 'Pending') fail(409,'Withdraw the submitted week before editing it.');
  // An early approval must not prevent logging a later workday in the same week.
  // New work resets the week to Draft and requires a new approval.
  if (sheet?.status === 'Approved' && date === today() && sheet.entries.some(e=>e.day===day && !isBreakRow(e))) fail(409,'This week was approved. Request a correction once the day closes.');
  const before = sheet?.entries.map(e => e.toObject()) || [];
  const changed = change(before, day, sheet);
  checkOverlap(changed, day);
  const entries = netDay(changed, day);
  dropStaleBilling(before, entries);
  if (entries.length > 100) fail(400, 'Maximum 100 entries per week');
  if (!sheet) sheet = new Sheet({ tenantId: u.tenantId, employeeId: u.employeeId, weekStart });
  Object.assign(sheet, { entries, totalHours: validateEntries(entries), status: 'Draft', approverId: null, rejectReason: '' });
  await sheet.save({ session });
  await startWorkedTasks(u.tenantId, u.employeeId, entries.filter(e => e.day === day && e.taskId && e.hours > 0).map(e => e.taskId), session);
  return sheet;
}
module.exports = { today, requireOpenDay, span, changeDay };
