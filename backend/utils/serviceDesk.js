const Employee = require('../models/Employee');
const Case = require('../models/ServiceCase');

const queues = {
  'HR enquiry':'HR',
  'IT support':'IT operations',
  'Facilities':'Facilities coordinator',
  'Security request':'Security officer',
  'Payroll enquiry':'Payroll specialist',
  'Expense claim':'Finance controller',
};
const expense = 'Expense claim';
async function serviceRights(user) {
  const categories = Object.keys(queues).filter(category =>
    user.role === 'Admin' || queues[category] === user.role || queues[category] === user.duty);
  const reports = user.role === 'Manager'
    ? await Employee.distinct('_id', { tenantId:user.tenantId, managerUserId:user._id }) : [];
  return { categories, reports };
}

async function pendingServiceActions(user) {
  const { categories, reports } = await serviceRights(user);
  const scopes = [];
  const support = categories.filter(category => category !== expense);
  if (support.length) {
    scopes.push({ category:{ $in:support }, status:'Open' });
    scopes.push({ category:{ $in:support }, status:'In progress', ...(user.role==='Admin'?{}:{handler:user._id}) });
  }
  if (user.role==='Admin' || reports.length) {
    scopes.push({ category:expense, status:'Awaiting approval', ...(user.role==='Admin'?{}:{employeeId:{$in:reports}}) });
  }
  if (categories.includes(expense)) scopes.push({ category:expense, status:'Approved' });
  if (!scopes.length) return 0;
  return Case.countDocuments({tenantId:user.tenantId,employeeId:{$ne:user.employeeId},$or:scopes});
}

module.exports = { queues, expense, serviceRights, pendingServiceActions };
