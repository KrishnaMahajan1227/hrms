const people = ['Admin', 'HR'];
const managers = [...people, 'Manager'];
const payroll = { roles: people, duties: ['Payroll specialist'] };
const hiring = { roles: managers, duties: ['Recruiter'] };

// Each destination is defined once. Priorities move permitted links to the top.
const groups = [
  ['Daily work', [
    ['/attendance', 'Attendance', 'Attendance'],
    ['/projects', 'Projects & tasks', null],
    ['/approvals', 'Approval centre', null, { roles: managers }],
    ['/notifications', 'Notifications', null],
    ['/timesheets', 'Timesheets', 'Timesheets'],
    ['/leaves', 'Leave', 'LeaveManagement'],
    ['/requests', 'Attendance requests'],
    ['/holidays', 'Holiday calendar', 'LeaveManagement'],
    ['/bulletins', 'Notice board'],
  ]],
  ['People & access', [
    ['/employees', 'Employees', 'EmployeeMaster', { roles: people }],
    ['/org-structure', 'Organization structure', 'OrgStructure', { roles: people }],
    ['/onboarding', 'Onboarding', 'Onboarding'],
    ['/shifts', 'Shifts', 'Attendance', { roles: managers }],
    ['/exit-clearance', 'Exit clearance'],
  ]],
  ['Hiring', [
    ['/recruitment', 'Recruitment pipeline', 'Recruitment', hiring],
    ['/jobs', 'Job openings', 'Recruitment', hiring],
  ]],
  ['Payroll', [
    ['/payroll', 'Payroll overview', 'Payroll', payroll],
    ['/salary-structure', 'Salary structure', 'Payroll', payroll],
    ['/payroll/close', 'Close payroll cycle', 'Payroll', payroll],
    ['/payroll/run', 'Payroll runs & payslips', 'Payroll', payroll],
    ['/my-payslips', 'My payslips', 'Payroll', { profile: true }],
  ]],
  ['Performance', [
    ['/performance/my-goals', 'My goals', 'PerformanceEmployee'],
    ['/performance/my-reviews', 'My reviews', 'PerformanceEmployee'],
    ['/performance/team-goals', 'Team goals', 'PerformanceManager', { roles: managers }],
    ['/performance/team-reviews', 'Team reviews', 'PerformanceManager', { roles: managers }],
    ['/performance/admin-cycle', 'Review cycles', 'PerformanceAdmin', { roles: people }],
  ]],
  ['Support & reports', [
    ['/service-desk', 'Service desk'],
    ['/workforce-overview', 'Workforce overview', null, { roles: people, duties: ['Executive'] }],
    ['/audit-log', 'Audit log', null, { roles: ['Admin'], duties: ['Internal auditor'] }],
    ['/company-reports', 'Company reports', null, { roles: ['Admin'] }],
  ]],
  ['Account', [['/password', 'Change password']]],
];

const teamWork = ['/projects','/approvals','/requests', '/timesheets', '/leaves', '/attendance', '/performance/team-reviews'];
const priorities = {
  Employee: ['My work', ['/attendance', '/projects', '/timesheets', '/leaves', '/requests', '/holidays', '/bulletins']],
  Manager: ['Team management', teamWork],
  HR: ['HR operations', ['/employees','/approvals', '/requests', '/leaves', '/onboarding', '/recruitment', '/attendance']],
  Admin: ['Administration', ['/employees', '/projects','/approvals', '/workforce-overview', '/org-structure', '/audit-log', '/company-reports']],
  Recruiter: ['Hiring', ['/recruitment', '/jobs', '/onboarding']],
  'Payroll specialist': ['Payroll operations', ['/payroll', '/payroll/close', '/payroll/run', '/salary-structure']],
  'IT operations': ['IT operations', ['/service-desk', '/onboarding', '/exit-clearance']],
  'Facilities coordinator': ['Facilities', ['/service-desk', '/exit-clearance']],
  'Security officer': ['Security', ['/service-desk', '/exit-clearance']],
  'Finance controller': ['Finance', ['/service-desk', '/exit-clearance']],
  'Internal auditor': ['Audit', ['/audit-log', '/service-desk']],
  Executive: ['Leadership', ['/workforce-overview', '/bulletins']],
};
const queueDuties = ['IT operations','Facilities coordinator','Security officer','Finance controller'];

export function workspaceMenu(user) {
  if (!user || user.role === 'Superadmin') return [];
  const [title, order] = priorities[user.duty] || priorities[user.role] || priorities.Employee;
  const links = new Map();
  const sections = groups.map(([name, items]) => {
    const remaining = [];
    for (const [path, label, module, rule = {}] of items) {
      if (module && !user.modules?.includes(module)) continue;
      if (rule.roles && !rule.roles.includes(user.role) && !rule.duties?.includes(user.duty)) continue;
      if (rule.profile && !user.employeeId) continue;
      const queue = path === '/service-desk' && queueDuties.includes(user.duty);
      const teamAttendance = path==='/attendance' && managers.includes(user.role);
      const link = { path, to: queue ? path + '?view=queue' : teamAttendance ? path + '?view=team' : path,
        label: queue ? 'Assigned requests' : teamAttendance ? 'Team attendance' :
          managers.includes(user.role) && path==='/leaves'?'Team leave':
          managers.includes(user.role) && path==='/timesheets'?'Team timesheets':label };
      links.set(path, link);
      if (!order.includes(path)) remaining.push(link);
    }
    return { title: name, links: remaining };
  });
  const personal = managers.includes(user.role) ? [
    ['/attendance','My attendance'],['/leaves','My leave'],['/timesheets','My timesheet'],
  ].filter(([path])=>links.has(path))
   .map(([path,label])=>({path,label,to:path+'?view=mine'})) : [];
  const sectionsInOrder = [{title, links:order.map(path=>links.get(path)).filter(Boolean)},
    {title:'Personal workspace',links:personal}, ...sections];
  return sectionsInOrder.filter(section=>section.links.length);
}

export function selectedDestination(link, location, role) {
  if (link.path!==location.pathname) return false;
  if (!managers.includes(role) || !['/attendance','/leaves','/timesheets'].includes(link.path)) return true;
  const selected = new URLSearchParams(location.search).get('view') || (link.path==='/attendance'?'mine':'team');
  return (link.to.includes('view=mine')?'mine':'team')===selected;
}
