const Employee = require('../models/Employee');
const User = require('../models/User');
const reviewerRoles = ['Manager', 'Admin', 'HR'];
const activeReviewers = tenantId => ({ tenantId, role: { $in: reviewerRoles }, disabled: { $ne: true } });

// The reporting manager decides. Admin covers only people who have no active reporting manager.
async function approvalScope(u) {
  let ids = await Employee.distinct('_id', { tenantId: u.tenantId, managerUserId: u._id });
  if (u.role === 'Admin') {
    const managers = await User.distinct('_id', activeReviewers(u.tenantId));
    ids = ids.concat(await Employee.distinct('_id', { tenantId: u.tenantId, $or: [{ managerUserId: { $nin: managers } }, { $expr: { $eq: ['$managerUserId', '$userId'] } }] }));
  }
  return [{ employeeId: { $in: ids } }, { employeeId: { $ne: u.employeeId } }];
}

async function approverUsers(tenantId, employee, session) {
  const manager = employee.managerUserId && await User.findOne({ ...activeReviewers(tenantId), _id: employee.managerUserId }).select('_id name').session(session || null);
  if (manager && String(manager._id) !== String(employee.userId)) return [manager];
  return User.find({ tenantId, role: 'Admin', disabled: { $ne: true }, _id: { $ne: employee.userId } }).select('_id name').session(session || null);
}
module.exports = { approvalScope, approverUsers };
