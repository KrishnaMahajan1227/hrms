// The base role controls self-service and line management. Duties add a specific job responsibility.
const assignments = {
  'Team lead': { role: 'Manager' },
  'Delivery manager': { role: 'Manager' },
  Recruiter: { role: 'Employee', modules: ['Recruitment'] },
  'Payroll specialist': { role: 'Employee', modules: ['Payroll', 'PayrollRun', 'PayrollClose', 'SalaryStructure'] },
  'IT operations': { role: 'Employee', modules: ['Onboarding'] },
  'Facilities coordinator': { role: 'Employee' },
  'Security officer': { role: 'Employee' },
  'Finance controller': { role: 'Employee' },
  'Internal auditor': { role: 'Employee' },
  Executive: { role: 'Employee' },
};
module.exports = assignments;
