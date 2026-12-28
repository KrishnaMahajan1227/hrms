// Breaks are listed in the timesheet but never counted as working hours.
const Sheet = require('../models/Timesheet');
const { weekOf, validateEntries, isBreakRow } = require('./projectRules');

const NAMES = { lunch: 'Lunch break', short: 'Short break' };
const breakName = kind => NAMES[kind] || 'Break';
const zone = () => process.env.APP_TIMEZONE || 'Asia/Kolkata';
const localDate = v => new Date(v).toLocaleDateString('en-CA', { timeZone: zone() });
const clock = v => new Date(v).toLocaleTimeString('en-GB', { timeZone: zone(), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

const toMinutes = v => v.split(':')[0] * 60 + Number(v.split(':')[1]);
// An end of 00:00 means midnight at the end of the day.
const range = e => [toMinutes(e.start), toMinutes(e.end) || 1440];
const overlaps = (a, b) => { const [s, t] = range(a), [u, v] = range(b); return s < v && u < t; };

// Sets each timed work row of one day to its duration minus the breaks inside it.
function netDay(entries, day) {
  const timed = e => e.day === day && e.start && e.end;
  const breaks = entries.filter(e => timed(e) && isBreakRow(e)).map(range).sort((a, b) => a[0] - b[0]);
  return entries.map(e => {
    if (e.day !== day) return e;
    if (isBreakRow(e)) return { ...e, isBreak: true };
    if (!timed(e)) return e;
    const [from, to] = range(e);
    let until = from, rest = 0;
    for (const [s, t] of breaks) {
      const a = Math.max(s, until), b = Math.min(t, to);
      if (b > a) { rest += b - a; until = b; }
    }
    return { ...e, hours: Math.round((to - from - rest) / 60 * 100) / 100 };
  });
}

// Copies the breaks of one attendance record into that day's timesheet. It does not
// need the day to be open, because these rows come from the punches themselves.
async function syncPunchBreaks(att, session) {
  const { tenantId, employeeId } = att;
  const date = localDate(att.date);
  const { weekStart, day } = weekOf(date);
  const rows = (att.breaks || []).flatMap(b => {
    if (!att.clockIn || !b.end || localDate(b.start) !== date) return [];
    const start = clock(b.start), end = localDate(b.end) === date ? clock(b.end) : '00:00';
    if (start === end) return []; // shorter than a minute
    const hours = Math.round(((toMinutes(end) || 1440) - toMinutes(start)) / 60 * 100) / 100;
    return [{ day, isBreak: true, auto: true, project: 'Break', task: breakName(b.kind), start, end, hours, notes: '' }];
  });
  let sheet = await Sheet.findOne({ tenantId, employeeId, weekStart }).session(session);
  const before = sheet?.entries.map(e => e.toObject()) || [];
  if (!rows.length && !before.some(e => e.day === day && e.auto)) return;
  // The punch wins over a break typed by hand for the same time.
  const kept = before.filter(e => !(e.day === day && (e.auto || (isBreakRow(e) && e.start && rows.some(r => overlaps(e, r))))));
  const entries = netDay([...kept, ...rows.slice(0, Math.max(0, 100 - kept.length))], day);
  dropStaleBilling(before, entries);
  if (!sheet) sheet = new Sheet({ tenantId, employeeId, weekStart, status: 'Draft' });
  // An attendance correction that changes submitted hours must return for review.
  const totalHours = validateEntries(entries);
  if (['Pending','Approved'].includes(sheet.status) && (Math.abs(sheet.totalHours-totalHours)>0.00001 ||
      JSON.stringify(before.filter(e=>e.auto && e.day===day).map(e=>[e.start,e.end,e.task])) !==
      JSON.stringify(entries.filter(e=>e.auto && e.day===day).map(e=>[e.start,e.end,e.task])))) {
    sheet.status = 'Draft';
    sheet.approverId = null;
    sheet.rejectReason = '';
  }
  Object.assign(sheet, { entries, totalHours });
  await sheet.save({ session });
}

// A manager's billing mark stays only while the hours are unchanged.
function dropStaleBilling(before, entries) {
  for (const row of entries) {
    if (row.billedHours == null) continue;
    const old = before.find(o => o.day === row.day && String(o.taskId || '') === String(row.taskId || '') && (o.start || '') === (row.start || '') && (row.taskId || o.task === row.task));
    if (old && +old.hours !== +row.hours) row.billedHours = undefined;
  }
}

module.exports = { breakName, netDay, overlaps, dropStaleBilling, syncPunchBreaks, clock };
