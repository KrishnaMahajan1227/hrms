const mongoose = require('mongoose');
const Employee = require('../models/Employee');
const Goal = require('../models/Goal');
const { fail, managerScope } = require('../utils/workforce');
const id = mongoose.isObjectIdOrHexString;
const same = (a, b) => Boolean(a && b && String(a) === String(b));
const isSelf = (req) => req.path.startsWith('/me/');
function text(value, max, required = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim()))
    fail(400, 'Check the goal title, description or feedback.');
  return value.trim();
}
function numeric(value, low, high) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < low || value > high)
    fail(400, 'Check progress (0–100) and weight (1–100).');
  return value;
}
async function teamFilter(user) {
  const scope = await managerScope(user);
  return scope.employeeId ? { ownerType: 'Employee', ownerId: scope.employeeId } : {};
}
function own(user) {
  if (!user.employeeId) fail(403, 'Link an employee profile first.');
  return { ownerType: 'Employee', ownerId: user.employeeId };
}
const filter = async (req) => ({
  tenantId: req.user.tenantId,
  ...(isSelf(req) ? own(req.user) : await teamFilter(req.user)),
});
function validate(row, b, full) {
  if ('progress' in b) row.progress = numeric(b.progress, 0, 100);
  if (!full) {
    if (Object.keys(b).some((k) => k !== 'progress'))
      fail(403, 'Only the assigning team can change the goal details.');
    return;
  }
  if ('title' in b || row.isNew) row.title = text(b.title, 150, true);
  if ('description' in b) row.description = text(b.description, 2000);
  if ('weight' in b) row.weight = numeric(b.weight, 1, 100);
  if ('status' in b) {
    if (!['Active', 'Closed'].includes(b.status)) fail(400, 'Select a valid status.');
    row.status = b.status;
  }
  for (const key of ['startDate', 'endDate'])
    if (key in b) {
      const raw = b[key];
      if (!raw) {
        row[key] = null;
        continue;
      }
      const date = new Date(raw);
      if (
        typeof raw !== 'string' ||
        !Number.isFinite(+date) ||
        date.toISOString().slice(0, 10) !== raw.slice(0, 10)
      )
        fail(400, 'Invalid date.');
      row[key] = date;
    }
  if (row.startDate && row.endDate && row.endDate < row.startDate)
    fail(400, 'Due date cannot precede the start.');
}
async function createGoal(req, res) {
  const u = req.user,
    b = req.body || {};
  const target = isSelf(req) ? own(u) : { ownerType: b.ownerType || 'Employee', ownerId: b.ownerId };
  if (
    isSelf(req) &&
    ((b.ownerId && !same(b.ownerId, u.employeeId)) || (b.ownerType && b.ownerType !== 'Employee'))
  )
    fail(403, 'You can only create your own goals.');
  if (target.ownerType === 'Employee') {
    if (
      !id(target.ownerId) ||
      !(await Employee.exists({
        tenantId: u.tenantId,
        _id: target.ownerId,
        ...(u.role === 'Manager' && !isSelf(req) ? { managerUserId: u._id } : {}),
      }))
    )
      fail(400, 'Choose an employee in your team.');
  } else if (!['Admin', 'HR'].includes(u.role) || !['Company', 'Team'].includes(target.ownerType))
    fail(403, 'Invalid goal scope.');
  else if (
    target.ownerType === 'Team' &&
    (!id(target.ownerId) ||
      !(await require('../models/User').exists({
        tenantId: u.tenantId,
        _id: target.ownerId,
        role: { $in: ['Manager', 'HR', 'Admin'] },
      })))
  )
    fail(400, 'Choose a reporting manager in this company.');
  if (target.ownerType === 'Company') target.ownerId = undefined;
  const row = new Goal({ ...target, tenantId: u.tenantId, createdBy: u._id });
  validate(row, b, true);
  if (b.parentGoalId) {
    if (!id(b.parentGoalId) || !(await Goal.exists({ _id: b.parentGoalId, ...(await filter(req)) })))
      fail(400, 'Invalid parent goal.');
    row.parentGoalId = b.parentGoalId;
  }
  await row.save();
  res.status(201).json(row);
}
async function updateGoal(req, res) {
  const row = await Goal.findOne({ ...(await filter(req)), _id: req.params.id });
  if (!row) fail(404, 'Goal not found.');
  const b = req.body || {};
  if ((b.ownerId && !same(b.ownerId, row.ownerId)) || (b.ownerType && row.ownerType !== b.ownerType))
    fail(400, 'Goal ownership cannot be changed.');
  const self = isSelf(req);
  if (self && row.status === 'Closed' && !same(row.createdBy, req.user._id))
    fail(409, 'This goal is closed.');
  validate(row, b, !self || same(row.createdBy, req.user._id));
  await row.save();
  res.json(row);
}
async function feedback(req, res) {
  const row = await Goal.findOne({ ...(await filter(req)), _id: req.params.id, ownerType: 'Employee' });
  if (!row) fail(404, 'Goal not found.');
  if (same(row.ownerId, req.user.employeeId)) fail(403, 'Another reviewer must provide feedback.');
  const note = text(req.body?.note, 1000, true);
  row.feedback.push({ author: req.user._id, note, progress: row.progress });
  await row.save();
  res.json(row);
}
const populated = (query) =>
  query.populate('createdBy', 'name').populate('feedback.author', 'name').sort({ createdAt: -1 }).lean();
async function listMyGoals(req, res) {
  const u = req.user;
  if (!u.employeeId) return res.json([]);
  const employee = await Employee.findOne({ _id: u.employeeId, tenantId: u.tenantId })
    .select('managerUserId')
    .lean();
  const or = [own(u), { ownerType: 'Company' }];
  if (employee?.managerUserId) or.push({ ownerType: 'Team', ownerId: employee.managerUserId });
  res.json(await populated(Goal.find({ tenantId: u.tenantId, $or: or })));
}
async function listGoals(req, res) {
  const q = await filter(req),
    { ownerId, ownerType } = req.query;
  const criteria = {};
  if (ownerId) criteria.ownerId = ownerId;
  if (ownerType) criteria.ownerType = ownerType;
  res.json(await populated(Goal.find({ $and: [q, criteria] })));
}
async function forReviews(rows, tenantId) {
  const ids = rows
    .filter((r) => !r.goalSnapshot)
    .map((r) => r.employeeId?._id || r.employeeId)
    .filter(Boolean);
  const goals = ids.length
    ? await Goal.find({ tenantId, ownerType: 'Employee', ownerId: { $in: ids } })
        .select('ownerId title progress status startDate endDate weight')
        .sort({ createdAt: -1 })
        .lean()
    : [];
  return rows.map((r) => {
    const c = r.cycleId,
      end = new Date(c?.periodEnd);
    end.setHours(23, 59, 59, 999);
    const relevant =
      r.goalSnapshot ||
      goals.filter(
        (g) =>
          same(g.ownerId, r.employeeId?._id || r.employeeId) &&
          (!g.startDate || g.startDate <= end) &&
          (!g.endDate || g.endDate >= c?.periodStart),
      );
    return { ...r, goals: relevant };
  });
}
module.exports = { createGoal, updateGoal, feedback, listMyGoals, listGoals, forReviews };
