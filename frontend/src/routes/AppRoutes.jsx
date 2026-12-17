import { lazy, Suspense, useContext } from 'react';
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthProvider } from "../context/AuthProvider.jsx";
import { AuthContext } from '../context/authContext.js';
import AppShell from "../components/AppShell";
import ProtectedRoute from "../components/ProtectedRoute";

const LandingPage = lazy(() => import("../pages/LandingPage"));
const LoginPage = lazy(() => import("../pages/LoginPage"));
const PlatformPage = lazy(() => import('../pages/PlatformPage'));
const RegisterPage = lazy(() => import("../pages/RegisterPage"));
const ExitClearance = lazy(() => import("../pages/ExitClearance"));
const Operations = lazy(() => import("../pages/Operations"));
const PasswordPage=lazy(()=>import('../pages/PasswordPage'));
const Bulletins=lazy(()=>import('../pages/Bulletins'));
const Workplace = lazy(() => import('../pages/Workplace'));
const ApprovalsPage = lazy(() => import("../pages/ApprovalsPage"));
const NotificationsPage = lazy(() => import("../pages/NotificationsPage"));
const ProjectsPage = lazy(() => import("../pages/ProjectsPage"));
const DashboardHome = lazy(() => import("../pages/DashboardHome"));

// pages
const EmployeeMasterPage = lazy(() => import("../pages/EmployeeMasterPage"));
const OrgStructurePage = lazy(() => import("../pages/OrgStructurePage"));
const AttendancePage = lazy(() => import("../pages/AttendancePage"));
const LeavePage = lazy(() => import("../pages/LeavePage"));
const TimesheetPage = lazy(() => import("../pages/TimesheetPage"));
const JobsPage = lazy(() => import("../pages/JobsPage"));
const RecruitmentPipeline = lazy(() => import("../pages/RecruitmentPipeline"));
const OnboardingPage = lazy(() => import("../pages/OnboardingPage"));
const HolidaysPage = lazy(() => import("../pages/HolidaysPage"));
const ShiftsPage = lazy(() => import("../pages/ShiftsPage"));
const PayrollClose = lazy(() => import("../pages/PayrollClose"));
const PayrollRun = lazy(() => import("../pages/PayrollRun"));
const PayrollPage = lazy(() => import("../pages/PayrollPage"));
const EmployeePayslips = lazy(() => import("../pages/EmployeePayslips"));
const SalaryStructurePage = lazy(() => import("../pages/SalaryStructurePage"));
const MyGoals = lazy(() => import("../pages/Performance/MyGoals"));
const MyReviews = lazy(() => import("../pages/Performance/MyReviews"));
const TeamReviews = lazy(() => import("../pages/Performance/TeamReviews"));
const AdminCycles = lazy(() => import("../pages/Performance/AdminCycles"));
const ApplyJob = lazy(() => import("../pages/ApplyJob"));

function Entry({ children, allowReturn = false }) {
  const { user, loading } = useContext(AuthContext);
  const { state } = useLocation();
  if (loading) return <p className="container py-4" role="status">Opening workspace…</p>;
  if (!user) return children;
  const path=state?.returnTo;
  const mayReturn=allowReturn && typeof path==='string' && /^\/[a-z][a-z0-9/-]*(?:[?#].*)?$/i.test(path) &&
    !/^\/(login|signup|register-company|welcome|platform)(?:[/?#]|$)/i.test(path);
  return <Navigate to={user.role==='Superadmin'?'/platform':user.mustChangePassword?'/password':mayReturn?path:user.role==='Employee'?'/attendance':'/dashboard'} replace />;
}

function Home(){
  const {user}=useContext(AuthContext);
  return user.role==='Employee'?<Navigate to="/attendance" replace/>:<DashboardHome/>;
}
export default function AppRoutes() {
  return (
    <AuthProvider>
      <Suspense fallback={<div className="container py-4" role="status">Loading page…</div>}>
      <Routes>
        {/* public marketing page at /welcome (optional) */}
        <Route path="/" element={<Entry><LandingPage /></Entry>} />
        <Route path="/welcome" element={<Navigate to="/" replace />} />
        <Route path="/login" element={<Entry allowReturn><LoginPage /></Entry>} />
        <Route path="/signup" element={<Navigate to="/login" replace />} />
        <Route path="/register-company" element={<RegisterPage />} />
        <Route path="/platform" element={<ProtectedRoute roles={['Superadmin']}><PlatformPage/></ProtectedRoute>}/>
        <Route path="/apply" element={<ApplyJob />} />         
        {/* everything else under the AppShell so sidebar is default */}
        <Route element={<ProtectedRoute><AppShell /></ProtectedRoute>}>
          <Route path="/dashboard" element={<Home />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/approvals" element={<ApprovalsPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/bulletins" element={<Bulletins/>}/>
          <Route path="/password" element={<PasswordPage/>}/>
          <Route path="/requests" element={<Workplace section="requests"/>}/>
          <Route path="/exit-clearance" element={<ExitClearance/>}/>
          <Route path="/service-desk" element={<Operations key="cases" section="cases"/>}/>
          <Route path="/workforce-overview" element={<ProtectedRoute roles={['Admin','HR']} duties={['Executive']}><Operations key="insights" section="insights"/></ProtectedRoute>}/>
          <Route path="/audit-log" element={<ProtectedRoute roles={['Admin']} duties={['Internal auditor']}><Operations key="audit" section="audit"/></ProtectedRoute>}/>
          <Route path="/directory" element={<Navigate to="/employees" replace />} />


          <Route path="/employees" element={<EmployeeMasterPage />} />
          <Route path="/org-structure" element={<OrgStructurePage />} />
          <Route path="/attendance" element={<AttendancePage />} />
          <Route path="/leaves" element={<LeavePage />} />
          <Route path="/timesheets" element={<TimesheetPage />} />
          <Route path="/jobs" element={<JobsPage />} />
          <Route path="/recruitment" element={<RecruitmentPipeline />} />
          <Route path="/onboarding" element={<OnboardingPage />} />
          <Route path="/holidays" element={<HolidaysPage />} />
          <Route path="/shifts" element={<ShiftsPage />} />

          {/* payroll */}
          <Route path="/payroll" element={<PayrollPage />} />
          <Route path="/payroll/close" element={<PayrollClose />} />
          <Route path="/payroll/run" element={<PayrollRun />} />
          <Route path="/my-payslips" element={<EmployeePayslips />} />
          <Route path="/salary-structure" element={<SalaryStructurePage />} />

          {/* performance */}
          <Route path="/performance/my-goals" element={<MyGoals />} />
          <Route path="/performance/my-reviews" element={<MyReviews />} />
          <Route path="/performance/team-goals" element={<ProtectedRoute roles={['Manager','Admin','HR']}><MyGoals key="team" team/></ProtectedRoute>} />
          <Route path="/performance/team-reviews" element={<ProtectedRoute roles={['Manager','Admin','HR']}><TeamReviews/></ProtectedRoute>} />
          <Route path="/performance/admin-cycle" element={<AdminCycles />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </AuthProvider>
  );
}
