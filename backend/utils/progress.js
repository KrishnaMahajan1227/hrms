// Progress is never typed by hand. It comes from task status and the hours saved in timesheets.
const Project = require('../models/Project');
const Task = require('../models/ProjectTask');
const Sheet = require('../models/Timesheet');

// Saved timesheet hours per task.
async function loggedHours(tenantId, taskIds, byEmployee = false) {
  if (!taskIds.length) return new Map();
  const match = { 'entries.taskId': { $in: taskIds } };
  // Exclude unrelated weeks before expanding their entries, then filter the entries again.
  const rows = await Sheet.aggregate([
    { $match: { tenantId, ...match } }, { $unwind: '$entries' }, { $match: match },
    { $group: { _id: byEmployee ? { task: '$entries.taskId', employee: '$employeeId' } : '$entries.taskId', hours: { $sum: '$entries.hours' },
      approvedHours: { $sum: { $cond: [{ $eq: ['$status', 'Approved'] }, '$entries.hours', 0] } } } },
    ...(byEmployee ? [{ $group: {
      _id: '$_id.task', hours: { $sum: '$hours' }, approvedHours: { $sum: '$approvedHours' },
      contributors: { $push: { employeeId: '$_id.employee', hours: '$hours' } },
    } }] : []),
  ]);
  return new Map(rows.map(r => [String(r._id), r]));
}

// A task with saved time has started, even if nobody changed its status.
const statusOf = (task, hours = 0) => (task.status === 'To Do' && hours > 0 ? 'In Progress' : task.status);

// Completed is 100%. An open task never shows 100%, however many hours it takes.
function taskProgress(task, hours = 0) {
  if (task.status === 'Completed') return 100;
  const review = task.status === 'In Review' ? 90 : 0;
  if (task.estimatedHours > 0) return Math.max(review, Math.min(95, Math.round(hours / task.estimatedHours * 100)));
  return review || (hours > 0 || task.status === 'In Progress' ? 50 : 0);
}

// Bigger tasks count for more, but only when every task has an estimate.
function projectProgress(rows) {
  if (!rows.length) return 0;
  const weighted = rows.every(r => r.estimatedHours > 0);
  const weight = r => (weighted ? r.estimatedHours : 1);
  const value = Math.round(rows.reduce((s, r) => s + r.progress * weight(r), 0) / rows.reduce((s, r) => s + weight(r), 0));
  return rows.every(r => r.status === 'Completed') ? 100 : Math.min(99, value);
}

// Keeps the project status in step with its tasks. "On Hold" is the manager's call and stays.
async function syncProjects(tenantId, projectIds, session = null) {
  for (const projectId of new Set(projectIds.map(String))) {
    const project = await Project.findOne({ _id: projectId, tenantId, archived: false }).session(session);
    if (!project || project.status === 'On Hold') continue;
    const tasks = await Task.find({ tenantId, projectId, archived: false }).select('status').session(session).lean();
    if (!tasks.length) continue;
    const done = tasks.every(t => t.status === 'Completed');
    if (done && project.status !== 'Completed') Object.assign(project, { status: 'Completed', autoCompleted: true });
    else if (!done && (project.status === 'Completed' || (project.status === 'Planned' && tasks.some(t => t.status !== 'To Do'))))
      Object.assign(project, { status: 'Active', autoCompleted: false });
    else continue;
    await project.save({ session });
  }
}

// Time saved on a task that was not started yet starts it.
async function startWorkedTasks(tenantId, employeeId, taskIds, session) {
  if (!taskIds.length) return;
  const filter = { tenantId, assigneeId: employeeId, _id: { $in: taskIds }, archived: false };
  await Task.updateMany({ ...filter, status: 'To Do' }, { $set: { status: 'In Progress' }, $unset: { historyOnly: 1 } }, { session });
  const tasks = await Task.find(filter).select('projectId').session(session).lean();
  await syncProjects(tenantId, tasks.map(t => t.projectId), session);
}

module.exports = { loggedHours, statusOf, taskProgress, projectProgress, syncProjects, startWorkedTasks };
