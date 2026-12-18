import { loadScreen } from './screen';
import axios from 'axios';
import { apiBase } from '../api';
import { localDay } from '../localDate.mjs';
import { workspaceMenu } from '../components/workspaceMenu.mjs';

const screens = {
  '/dashboard':'DashboardHome', '/attendance':'AttendancePage', '/projects':'ProjectsPage',
  '/timesheets':'TimesheetPage', '/leaves':'LeavePage', '/holidays':'HolidaysPage',
  '/employees':'EmployeeMasterPage', '/requests':'Workplace', '/approvals':'ApprovalsPage',
  '/notifications':'NotificationsPage','/bulletins':'Bulletins','/org-structure':'OrgStructurePage',
  '/shifts':'ShiftsPage','/jobs':'JobsPage','/recruitment':'RecruitmentPipeline','/onboarding':'OnboardingPage',
  '/payroll':'PayrollPage','/payroll/close':'PayrollClose','/payroll/run':'PayrollRun',
  '/my-payslips':'EmployeePayslips','/salary-structure':'SalaryStructurePage',
  '/performance/my-goals':'Performance/MyGoals','/performance/team-goals':'Performance/MyGoals',
  '/performance/my-reviews':'Performance/MyReviews','/performance/team-reviews':'Performance/TeamReviews',
  '/performance/admin-cycle':'Performance/AdminCycles','/exit-clearance':'ExitClearance',
  '/audit-log':'Operations','/workforce-overview':'Operations','/service-desk':'Operations',
  '/password':'PasswordPage','/platform':'PlatformPage'
};
export function preloadCode(path) {
  if (screens[path]) loadScreen(screens[path]).catch(() => {});
}

export function calendarRange(value) {
  const start = new Date(value.getFullYear(), value.getMonth(), 1);
  start.setDate(1 - start.getDay());
  const end = new Date(value.getFullYear(), value.getMonth()+1, 0);
  end.setDate(end.getDate() + 6 - end.getDay());
  return {from:localDay(start),to:localDay(end)};
}

// Warm only the destination the user is opening. Never enumerate or fetch
// other roles' pages. The API enforces its normal permissions on every read.
export function preloadScreen(to, user) {
  if (!user || user.mustChangePassword || !to || navigator.connection?.saveData) return;
  const [path, query] = to.split('?');
  const allowed = path === '/dashboard' ? !['Employee','Superadmin'].includes(user.role)
    : workspaceMenu(user).some(group => group.links.some(link => link.path === path));
  if (!allowed) return;
  preloadCode(path);
  const view = new URLSearchParams(query).get('view');
  const mine = user.role === 'Employee' || view === 'mine';
  const get = (route, params) => axios.get(apiBase+'/api/'+route,{params}).catch(()=>{});
  const today = new Date();
  switch (path) {
    case '/attendance':
      if (user.role !== 'Employee' && view === 'team') {
        get('attendance',{page:1});
        get('employees',{fields:'names'});
      } else if (user.employeeId) get('attendance/me/calendar',calendarRange(today));
      break;
    case '/dashboard':
      get('workplace/overview');
      if (user.employeeId && user.modules.includes('Attendance')) get('attendance/me/today');
      break;
    case '/leaves':
      get('leaves/workspace',{view:mine?'mine':'team'});
      break;
    case '/timesheets':
      today.setDate(today.getDate()-(today.getDay()+6)%7);
      if (!mine || user.employeeId) get('timesheets',{weekStart:localDay(today),employeeId:mine?user.employeeId:undefined});
      if (mine && user.employeeId) get('projects/my-tasks');
      break;
    case '/employees': get('employees'); break;
    case '/projects': get('projects'); break;
    case '/approvals': get('workplace/approvals'); break;
    case '/requests': get('workplace/requests'); break;
    case '/notifications': get('workplace/notifications'); break;
    case '/bulletins': if (view !== 'sent') get('workplace/bulletins'); break;
    case '/holidays': get('holidays'); break;
    case '/jobs': get('jobs'); break;
    case '/onboarding': get('onboarding'); break;
    case '/performance/my-goals': if (user.employeeId) get('performance/me/goals'); break;
    case '/performance/team-goals': get('performance/manager/goals',{ownerType:'Employee'}); break;
    case '/performance/my-reviews': get('performance/me/reviews'); break;
    case '/performance/team-reviews': get('performance/manager/reviews'); break;
    case '/org-structure': for (const kind of ['departments','designations','locations']) get('org-structure/'+kind); break;
  }
}
