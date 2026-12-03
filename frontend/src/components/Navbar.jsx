import { useContext, useMemo, useState } from "react";
import { Navbar, Nav, NavDropdown, Container, Offcanvas, Button } from "react-bootstrap";
import { Link, useNavigate } from "react-router-dom";
import { AuthContext } from "../context/authContext";

// Helpers
const hasMod = (user, mod) =>
  !!(user && Array.isArray(user.modules) && user.modules.includes(mod));

const isManagerOrAbove = (user) =>
  !!user && ["Manager", "HR", "Admin"].includes(user.role);

const isHRorAdmin = (user) =>
  !!user && ["HR", "Admin"].includes(user.role);

/**
 * NavbarComponent
 * Props:
 * - variant: "top" (default) | "sidebar"
 */
export default function NavbarComponent({ variant = "top" }) {
  const { user, logout } = useContext(AuthContext);
  const [showDrawer, setShowDrawer] = useState(false);
  const navigate = useNavigate();

  const links = useMemo(() => {
    if (!user) return { core: [], recruitment: [], payroll: [], performance: [], extra: [] };

    // Core (employee/ops)
    const core = [
      hasMod(user, "EmployeeMaster") && { label: "Employees", to: "/employees" },
      hasMod(user, "OrgStructure") && { label: "Org Structure", to: "/org-structure" },
      hasMod(user, "Attendance") && { label: "Attendance", to: "/attendance" },
      hasMod(user, "LeaveManagement") && { label: "Leaves", to: "/leaves" },
      hasMod(user, "Timesheets") && { label: "Timesheets", to: "/timesheets" },
      hasMod(user, "Holidays") && { label: "Holidays", to: "/holidays" },
      hasMod(user, "Shifts") && { label: "Shifts", to: "/shifts" },
    ].filter(Boolean);

    // Recruitment
    const recruitment = [
      hasMod(user, "Recruitment") && { label: "Pipeline", to: "/recruitment" },
      hasMod(user, "Recruitment") && { label: "Jobs", to: "/jobs" },
      hasMod(user, "Onboarding") && { label: "Onboarding", to: "/onboarding" },
    ].filter(Boolean);

    // Payroll
    const payroll = [
      (hasMod(user, "Payroll") || hasMod(user, "PayrollRun") || hasMod(user, "PayrollClose")) && { label: "Payroll Home", to: "/payroll" },
      hasMod(user, "PayrollRun") && { label: "Run", to: "/payroll/run" },
      hasMod(user, "PayrollClose") && { label: "Close", to: "/payroll/close" },
      hasMod(user, "SalaryStructure") && { label: "Salary Structure", to: "/salary-structure" },
      // everyone can see their own payslips (if logged in)
      { label: "My Payslips", to: "/my-payslips" },
    ].filter(Boolean);

    // Performance
    const performance = [
      hasMod(user, "PerformanceMyGoals") && { label: "My Goals", to: "/performance/my-goals" },
      hasMod(user, "PerformanceMyReviews") && { label: "My Reviews", to: "/performance/my-reviews" },
      (hasMod(user, "PerformanceManager") && isManagerOrAbove(user)) && { label: "Team Reviews", to: "/performance/team-reviews" },
      (hasMod(user, "PerformanceAdmin") && isHRorAdmin(user)) && { label: "Review Cycles (Admin)", to: "/performance/admin-cycle" },
      (hasMod(user, "PerformanceAdmin") && isHRorAdmin(user)) && { label: "Review Browser (Admin)", to: "/performance/reviews" },
      (hasMod(user, "PerformanceManager") && isManagerOrAbove(user)) && { label: "Review Browser (Manager)", to: "/performance/manager-reviews" },
    ].filter(Boolean);

    const extra = [
      // Add more global links here if needed
    ];

    return { core, recruitment, payroll, performance, extra };
  }, [user]);

  const handleLogout = () => {
    logout?.();
    navigate("/login");
  };

  // Shared nav content (used by top + sidebar)
  const NavContent = () => (
    <>
      {/* Core */}
      {links.core.length > 0 && (
        <NavDropdown title="Core" id="nav-core" className="hr-nav-dropdown">
          {links.core.map((l) => (
            <NavDropdown.Item as={Link} to={l.to} key={l.to}>
              {l.label}
            </NavDropdown.Item>
          ))}
        </NavDropdown>
      )}

      {/* Recruitment */}
      {links.recruitment.length > 0 && (
        <NavDropdown title="Recruitment" id="nav-recruitment" className="hr-nav-dropdown">
          {links.recruitment.map((l) => (
            <NavDropdown.Item as={Link} to={l.to} key={l.to}>
              {l.label}
            </NavDropdown.Item>
          ))}
        </NavDropdown>
      )}

      {/* Payroll */}
      {links.payroll.length > 0 && (
        <NavDropdown title="Payroll" id="nav-payroll" className="hr-nav-dropdown">
          {links.payroll.map((l) => (
            <NavDropdown.Item as={Link} to={l.to} key={l.to}>
              {l.label}
            </NavDropdown.Item>
          ))}
        </NavDropdown>
      )}

      {/* Performance */}
      {links.performance.length > 0 && (
        <NavDropdown title="Performance" id="nav-performance" className="hr-nav-dropdown">
          {links.performance.map((l) => (
            <NavDropdown.Item as={Link} to={l.to} key={l.to}>
              {l.label}
            </NavDropdown.Item>
          ))}
        </NavDropdown>
      )}
    </>
  );

  if (variant === "sidebar") {
    // Collapsible sidebar using Offcanvas
    return (
      <>
        <div className="hr-sidebar d-flex align-items-center justify-content-between px-3">
          <div className="hr-sidebar__brand" onClick={() => navigate("/")}>HR ERP</div>
          <Button variant="light" size="sm" onClick={() => setShowDrawer(true)}>
            Menu
          </Button>
        </div>

        <Offcanvas show={showDrawer} onHide={() => setShowDrawer(false)} className="hr-sidebar__drawer" backdrop>
          <Offcanvas.Header closeButton>
            <Offcanvas.Title>Navigation</Offcanvas.Title>
          </Offcanvas.Header>
          <Offcanvas.Body>
            <Nav className="flex-column">
              <NavContent />
            </Nav>
            <div className="hr-sidebar__footer mt-4">
              {user ? (
                <>
                  <div className="small mb-2">Signed in as <b>{user.name || user.email}</b></div>
                  <Button variant="outline-danger" size="sm" onClick={handleLogout}>Logout</Button>
                </>
              ) : (
                <Button as={Link} to="/login" size="sm">Login</Button>
              )}
            </div>
          </Offcanvas.Body>
        </Offcanvas>
      </>
    );
  }

  // Top navbar (default)
  return (
    <Navbar expand="lg" className="hr-navbar" sticky="top">
      <Container>
        <Navbar.Brand as={Link} to="/">HR ERP</Navbar.Brand>
        <Navbar.Toggle aria-controls="hr-navbar-nav" />
        <Navbar.Collapse id="hr-navbar-nav">
          <Nav className="me-auto">
            <NavContent />
          </Nav>
          <Nav>
            {user ? (
              <NavDropdown title={user.name || user.email} id="nav-user" align="end" className="hr-nav-dropdown">
                <NavDropdown.Item as={Link} to="/employee-dashboard">My Dashboard</NavDropdown.Item>
                <NavDropdown.Divider />
                <NavDropdown.Item onClick={handleLogout}>Logout</NavDropdown.Item>
              </NavDropdown>
            ) : (
              <>
                <Nav.Link as={Link} to="/login">Login</Nav.Link>
                <Nav.Link as={Link} to="/register-company">Register a company</Nav.Link>
              </>
            )}
          </Nav>
        </Navbar.Collapse>
      </Container>
    </Navbar>
  );
}
