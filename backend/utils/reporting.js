const User = require('../models/User');
const Employee = require('../models/Employee');
const { fail, assignments } = require('./workforce');
const mongoose = require('mongoose');
const reportingRoles = ['Manager', 'HR', 'Admin'];
const roleForDesignation = title => managerialTitle(title) ? 'Manager' : 'Employee';
function managerialTitle(title) {
  return /\b(manager|director|head|vice president|president|ceo|cto|cfo|coo|chro|cio|chief|team lead|department lead)\b/i.test(title || '') && !/\b(assistant to|intern|trainee|office of)\b/i.test(title || '');
}
function accessForDesignation(title, previous, input, actorRole) {
  if (previous?.role === 'Admin') return {role:'Admin',duty:previous.duty || ''};
  if (actorRole !== 'Admin') return {role:previous?.role || 'Employee',duty:previous?.duty || ''};
  const role = input.hrAccess === true || (input.hrAccess === undefined && previous?.role === 'HR') ? 'HR' : roleForDesignation(title);
  const requested = input.duty === undefined ? previous?.duty || '' : input.duty;
  if (input.duty && (!Object.hasOwn(assignments,input.duty) || assignments[input.duty].role !== role)) fail(400,'Choose an access profile compatible with the designation');
  return {role,duty:assignments[requested]?.role === role ? requested : ''};
}
async function eligibleManagers(tenantId, session) {
  const accounts = await User.find({tenantId,role:{$in:reportingRoles},disabled:{$ne:true}}).select('name email role').session(session || null).lean();
  const profiles = await Employee.find({tenantId,userId:{$in:accounts.map(a=>a._id)}}).select('userId designation department').session(session || null).lean();
  const byUser = new Map(profiles.map(p=>[String(p.userId),p]));
  return accounts.filter(a=>managerialTitle(byUser.get(String(a._id))?.designation)).map(a=>({...a,designation:byUser.get(String(a._id)).designation,department:byUser.get(String(a._id)).department}));
}
async function validateManager(tenantId, accountId, managerId, session) {
  if (!managerId) return null;
  if (!mongoose.isValidObjectId(managerId) || !(await eligibleManagers(tenantId,session)).some(a=>String(a._id)===String(managerId))) fail(400,'Choose an active reporting manager from this company');
  const seen = new Set(accountId ? [String(accountId)] : []);
  let current = managerId;
  while(current) {
    if(seen.has(String(current))) fail(400,'Reporting lines cannot form a cycle');
    seen.add(String(current));
    current = (await Employee.findOne({tenantId,userId:current}).select('managerUserId').session(session))?.managerUserId;
  }
  return managerId;
}
module.exports = {reportingRoles, managerialTitle, roleForDesignation, accessForDesignation, eligibleManagers, validateManager};
