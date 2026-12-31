const mongoose = require('mongoose');
const Task = require('../models/ProjectTask');
const Project = require('../models/Project');
const Employee = require('../models/Employee');
const User = require('../models/User');
const Audit = require('../models/AuditLog');
const { canManage, same } = require('./projectRules');
const { fail } = require('./workforce');

const valid = value => typeof value === 'string' && mongoose.isObjectIdOrHexString(value);

// The client sends the assignee it actually saw. Never transfer work from a
// different employee on a stale screen or a retried request.
function selection(body) {
  if (!valid(body?.assigneeId) || !Array.isArray(body.tasks) || !body.tasks.length || body.tasks.length > 1000)
    fail(400, 'Choose an employee and between 1 and 1,000 tasks.');
  const from = new Map();
  for (const row of body.tasks) {
    if (!valid(row?.taskId) || !valid(row.from) || from.has(row.taskId.toLowerCase()))
      fail(400, 'Choose each task once with its current assignee.');
    from.set(row.taskId.toLowerCase(), row.from.toLowerCase());
  }
  return { from, assigneeId: body.assigneeId.toLowerCase() };
}

// Used by both the selection dialog and the original single-task edit form.
// All membership, permission, owner and status checks run again on transaction retry.
async function reassignTasks(actor, body, session, edit = null) {
  const { from, assigneeId } = selection(body);
  const { tenantId } = actor;
  const scope = { tenantId, _id: { $in: [...from.keys()] } };
  const tasks = await Task.find(scope).select('projectId assigneeId status archived').session(session).lean();
  if (tasks.length !== from.size) fail(404, 'One or more tasks are unavailable. Refresh the list.');
  const projectIds = [...new Set(tasks.map(t => String(t.projectId)))];
  const projectScope = { tenantId, _id: { $in: projectIds } };
  const projects = await Project.find(projectScope).select('ownerUserId memberIds archived status').session(session).lean();
  if (projects.length !== projectIds.length || projects.some(p => !canManage(actor, p)))
    fail(403, 'You can only reassign tasks in projects you manage.');
  if ([...projects, ...tasks].some(row => row.archived || row.status === 'Completed'))
    fail(409, 'Only open tasks in unfinished, unarchived projects can be reassigned.');
  if (tasks.some(t => !same(t.assigneeId, from.get(String(t._id)))))
    fail(409, 'A task has already changed hands. Refresh and select the tasks again.');
  if (tasks.some(t => same(t.assigneeId, assigneeId)))
    fail(400, 'Choose someone new for every selected task.');
  if (projects.some(p => !p.memberIds.some(id => same(id, assigneeId))))
    fail(400, 'Choose a member of every selected project.');

  const staff = await Employee.find({ tenantId, _id: { $in: [assigneeId, ...new Set(from.values())] } })
    .select('name userId').session(session).lean();
  const people = new Map(staff.map(p => [String(p._id), p]));
  const target = people.get(assigneeId);
  if (!target?.userId || !await User.exists({ _id: target.userId, tenantId, disabled: { $ne: true } }).session(session))
    fail(400, 'Choose an active project team member.');

  // Serialize against team removals and changes of project manager. Keep the
  // existing task IDs so every saved hour, approval and billing mark stays put.
  await Project.updateMany(projectScope, { $inc: { __v: 1 } }, { session, timestamps: false });
  const changed = await Task.updateMany(scope, { $set: { ...edit, assigneeId }, $unset: { historyOnly: 1 } }, { session });
  if (changed.matchedCount !== tasks.length) fail(409, 'The task list changed. Refresh and try again.');
  await Audit.insertMany(tasks.map(t => ({
    tenantId, userId: actor._id, action: 'reassigned project task',
    details: {
      projectId: t.projectId, taskId: t._id, previousAssignee: t.assigneeId, assigneeId: target._id,
      fromName: people.get(String(t.assigneeId))?.name || 'Former employee', toName: target.name,
    },
  })), { session });
  return { count: tasks.length, assigneeId: target._id, name: target.name };
}

module.exports = { reassignTasks };
