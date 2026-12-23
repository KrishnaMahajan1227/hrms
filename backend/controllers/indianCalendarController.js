const mongoose = require('mongoose');
const Holiday = require('../models/Holiday');
const WorkRequest = require('../models/WorkRequest');
const Audit = require('../models/AuditLog');
const { indianCalendar } = require('../data/indiaHolidays');
const { dayStart, fail } = require('../utils/workforce');

const ymd = date => date.toLocaleDateString('en-CA');
function yearOf(value) {
  const year = Number(value);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) fail(400, 'Choose a year from 2000 to 2100.');
  return year;
}
function locationOf(value = '') {
  if (typeof value !== 'string' || value.length > 120) fail(400, 'Choose a valid location.');
  return value;
}
const saved = (tenantId, year, location, session = null) => Holiday.find({ tenantId, location,
  date: { $gte: dayStart(year + '-01-01'), $lt: dayStart((year + 1) + '-01-01') } }).session(session);

async function show(req, res) {
  const year = yearOf(req.query.year), location = locationOf(req.query.location);
  const calendar = indianCalendar(year);
  const rows = await saved(req.user.tenantId, year, location).lean();
  res.json({ ...calendar, items: calendar.items.map(item => {
    const row = rows.find(h => ymd(h.date) === item.date);
    return { ...item, choice: row ? (row.isOptional ? 'optional' : 'full') : 'none', savedName: row?.name || '' };
  }) });
}

// Saves only the dates the Admin or HR user changed, all or nothing.
async function mark(req, res) {
  const { tenantId, _id: userId } = req.user;
  const year = yearOf(req.body?.year), location = locationOf(req.body?.location);
  const choices = req.body?.choices;
  const byDate = new Map(indianCalendar(year).items.map(item => [item.date, item]));
  if (!Array.isArray(choices) || !choices.length || choices.length > byDate.size ||
      new Set(choices.map(c => c?.date)).size !== choices.length ||
      choices.some(c => !byDate.has(c?.date) || !['full', 'optional', 'none'].includes(c?.choice)))
    fail(400, 'Choose Full, Optional or Not a holiday for dates in this calendar.');
  await mongoose.connection.transaction(async session => {
    const rows = await saved(tenantId, year, location, session);
    for (const { date, choice } of choices) {
      const matches = rows.filter(h => ymd(h.date) === date);
      const isOptional = choice === 'optional';
      const changing = matches.filter((h, i) => choice === 'none' || i > 0 || h.isOptional !== isOptional);
      if (changing.length && await WorkRequest.exists({ tenantId, holidayId: { $in: changing.map(h => h._id) }, active: true }).session(session))
        fail(409, 'Employees have already selected the holiday on ' + date + '. It cannot be changed.');
      if (choice === 'none') for (const row of matches) await row.deleteOne({ session });
      else if (matches.length) { matches[0].isOptional = isOptional; await matches[0].save({ session }); }
      else await Holiday.create([{ tenantId, location, isOptional, date: dayStart(date), name: byDate.get(date).name }], { session });
    }
    await Audit.create([{ tenantId, userId, action: 'marked holiday calendar', details: { year, location, choices:
      choices.map(c => ({ date: c.date, choice: c.choice })) } }], { session });
  });
  res.json({ saved: choices.length });
}
module.exports = { show, mark };
