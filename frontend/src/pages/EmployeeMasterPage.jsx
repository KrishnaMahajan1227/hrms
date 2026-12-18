import { useSearchParams } from "react-router-dom";
import { apiBase } from "../api";
import { useCallback,useState, useEffect, useContext, useMemo } from "react";
import {
  Container,
  Table,
  Button,
  Modal,
  Form,
  Alert,
  Badge,
  Row,
  Col,
  InputGroup,
} from "react-bootstrap";
import { AuthContext } from "../context/authContext";
import ProtectedRoute from "../components/ProtectedRoute";
import axios from "axios";
import "../styles/EmployeeMasterPage.css";

const moduleLabel = (name) =>
  ({
    EmployeeMaster: "Employee directory",
    OrgStructure: "Organization structure",
    LeaveManagement: "Leave management",
    PerformanceEmployee: "Performance reviews",
  })[name] || name.replace(/([a-z])([A-Z])/g, "$1 $2");
const EmployeeMasterPage = () => {
  const { user } = useContext(AuthContext);
  const [employees, setEmployees] = useState([]);

  const [departments, setDepartments] = useState([]);

  const [locations, setLocations] = useState([]);
  const [designationRoles, setDesignationRoles] = useState({});
  const [accessProfiles, setAccessProfiles] = useState([]);
  const [managers, setManagers] = useState([]);

  // UX helpers (no backend change)
  const [search, setSearch] = useState("");

  // Add/Edit employee modal
  const [showModal, setShowModal] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    designation: "",
    department: "",
    location: "",
    userId: "",
    managerUserId: "",
    disabled: false,
    hrAccess: false,
    duty: "",
  });
  const [editingId, setEditingId] = useState(null);

  // Temporary password modal
  const [showPwModal, setShowPwModal] = useState(false);
  const [pwInfo, setPwInfo] = useState({ password: "", name: "", email: "" });

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [received, setReceived] = useState(false);
  const {names, reportsByManager} = useMemo(()=>{
    const names = new Map(managers.map(m=>[m._id,m.name]));
    const reportsByManager = new Map();
    for(const employee of employees){
      if(employee.userId?._id) names.set(employee.userId._id,employee.name);
      const id = employee.managerUserId;
      if(!id) continue;
      if(!reportsByManager.has(id)) reportsByManager.set(id,[]);
      reportsByManager.get(id).push(employee);
    }
    return {names,reportsByManager};
  },[employees,managers]);

  const fetchData = useCallback(async (sync = false,signal) => {
    setLoading(true);
    try {
      const token = localStorage.getItem("token");
      const config = { signal, headers: { Authorization: `Bearer ${token}` } };

      setError('');
      const errors=[];
      // Render the directory as soon as it arrives. Setup options and manager
      // choices may still be loading, so keep edit controls disabled until ready.
      const results = await Promise.allSettled(['','/placement-options','/reporting-managers'].map(
        async suffix=>{
          const result=await axios.get(apiBase+'/api/employees'+suffix,{...config, fresh:sync});
          if(!suffix && !signal?.aborted){ setEmployees(result.data);setReceived(true); }
          return result;
        }
      ));
      if(signal?.aborted)return;
      const [directory,placement,manager]=results;
      if(placement.status==='fulfilled'){
        const options=placement.value.data;
        setDepartments(options.departments);
        setLocations(options.locations);
        setDesignationRoles(options.designationRoles||{});
        setAccessProfiles(options.accessProfiles||[]);
      }
      if(manager.status==='fulfilled')setManagers(manager.value.data);
      results.forEach((r,i)=>{if(r.status==='rejected')errors.push(['Employees','Departments','Reporting managers'][i]+' unavailable. '+(r.reason.response?.data?.message||''));});
      // Existing designation sync is only necessary for legacy mismatches.
      // Never promote from a self-entered title. The server verifies the audit.
      if(user.role==='Admin' && directory.value?.headers?.['x-hr-check-reporting']==='1'){
        try {
          const {data} = await axios.post(apiBase+'/api/employees/sync-reporting-roles',{},config);
          if(data.updated && !signal?.aborted){
            const [list,leaders] = await Promise.all(['','/reporting-managers'].map(
              suffix=>axios.get(apiBase+'/api/employees'+suffix,config)
            ));
            if(!signal?.aborted){setEmployees(list.data);setManagers(leaders.data)}
          }
        } catch { if(!signal?.aborted)errors.push('Reporting roles could not be synced.'); }
      }
      if(errors.length)setError(errors.join(' '));
    } catch (err) {
      if(!signal?.aborted)setError(err.response?.data?.message || "Failed to fetch data");
    } finally {
      if(!signal?.aborted)setLoading(false);
    }
  },[user.role]);
  useEffect(() => {
    const controller=new AbortController();
    fetchData(false,controller.signal);
    return ()=>controller.abort();
  }, [fetchData]);

  const handleChange = ({ target: { name, value } }) =>
    setFormData((prev) => {
      if (name === "designation")
        return { ...prev, designation: value, duty: "" };
      if (name !== "department") return { ...prev, [name]: value };
      const candidates = managers.filter(
        (m) =>
          m.department === value &&
          m._id !== prev.userId &&
          (m.email || "").toLowerCase() !== prev.email.toLowerCase(),
      );
      return {
        ...prev,
        department: value,
        designation: "",
        duty: "",
        managerUserId: editingId
          ? prev.managerUserId
          : candidates.length === 1
            ? candidates[0]._id
            : "",
      };
    });
  const original = employees.find((employee) => employee._id === editingId);
  const designationOptions = new Set(
    departments.find((d) => d.name === formData.department)?.designations || [],
  );
  if (original && original.department === formData.department && original.designation)
    designationOptions.add(original.designation);
  const distribution = new Map();
  for (const employee of employees)
    distribution.set(
      employee.department,
      (distribution.get(employee.department) || 0) + 1,
    );
  const analytics = Array.from(distribution, ([_id, count]) => ({
    _id,
    count,
  }));

  const automaticRole =
    original?.userId?.role === "Admin"
      ? "Admin"
      : formData.hrAccess
        ? "HR"
        : designationRoles[formData.designation] ||
          (original?.designation === formData.designation
            ? original?.userId?.role
            : "") ||
          "Employee";
  const managerOptions = managers
    .filter(
      (m) =>
        m._id !== formData.userId &&
        (m.email || "").toLowerCase() !== formData.email.toLowerCase(),
    )
    .sort(
      (a, b) =>
        Number(b.department === formData.department) -
          Number(a.department === formData.department) ||
        (a.name || "").localeCompare(b.name || ""),
    );
  const protectedAccount =
    original?.userId?.role === "Admin" ||
    original?.userId?._id === user?._id ||
    (user?.role !== "Admin" &&
      ["HR", "Manager"].includes(original?.userId?.role));

  const copyToClipboard = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      alert("Copied!");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      alert("Copied!");
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const endpoint = editingId
        ? `/api/employees/${editingId}`
        : "/api/employees";
      const method = editingId ? "put" : "post";

      const payload = { ...formData };
      if (user.role !== "Admin") {
        delete payload.disabled;
        delete payload.hrAccess;
        delete payload.duty;
      }
      if (
        user.role === "Admin" &&
        !accessProfiles.some(
          (p) => p.name === payload.duty && p.role === automaticRole,
        )
      )
        payload.duty = "";
      if (protectedAccount) {
        delete payload.hrAccess;
        delete payload.duty;
        delete payload.disabled;
      }
      if (!payload.department || !payload.designation)
        throw new Error("Select a department and designation.");
      if (!editingId) {
        delete payload.userId; // backend auto-create/link on create
        if (!payload.hrAccess) delete payload.hrAccess;
        if (!payload.duty) delete payload.duty;
      } else if (!payload.userId) {
        delete payload.userId;
      }

      const res = await axios[method](`${apiBase}${endpoint}`, payload, {
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      });

      if (res?.data?.temporaryPassword) {
        const emp = res?.data?.employee || {};
        setPwInfo({
          password: res.data.temporaryPassword,
          name: emp?.name || payload.name || "",
          email: emp?.email || payload.email || "",
        });
        setShowPwModal(true);
      }

      await fetchData();
      setShowModal(false);
      setFormData({
        name: "",
        email: "",
        phone: "",
        designation: "",
        department: "",
        location: "",
        userId: "",
        managerUserId: "",
        disabled: false,
        hrAccess: false,
        duty: "",
      });
      setEditingId(null);
    } catch (err) {
      setError(
        err.response?.data?.message || err.response?.data?.errors?.[0]?.msg || err.message || "Operation failed",
      );
    } finally {
      setLoading(false);
    }
  };

  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (params.get("new") === "1") {
      handleAdd();
      setParams({}, { replace: true });
    }
  }, [params,setParams]);
  const handleAdd = () => {
    setError("");
    setEditingId(null);
    setFormData({
      name: "",
      email: "",
      phone: "",
      designation: "",
      department: "",
      location: "",
      userId: "",
      managerUserId: "",
      disabled: false,
      hrAccess: false,
      duty: "",
    });
    setShowModal(true);
  };

  const handleEdit = (employee) => {
    setError("");
    setFormData({
      name: employee.name || "",
      email: employee.email || employee.userId?.email || "",
      phone: employee.phone || "",
      designation: employee.designation,
      department: employee.department,
      location: employee.location,
      userId: employee.userId?._id || "",
      managerUserId: employee.managerUserId || "",
      disabled: !!employee.userId?.disabled,
      hrAccess: employee.userId?.role === "HR",
      duty: employee.userId?.duty || "",
    });
    setEditingId(employee._id);
    setShowModal(true);
  };

  const resetPassword = async () => {
    if (
      !editingId ||
      !window.confirm(
        "Reset this employee’s password? Their current sessions will be signed out.",
      )
    )
      return;
    setLoading(true);
    setError("");
    try {
      const { data } = await axios.post(
        `${apiBase}/api/workplace/directory/${editingId}/reset-password`,
        {},
        {
          headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
        },
      );
      setPwInfo({
        name: original.name,
        email: original.email,
        password: data.temporaryPassword,
      });
      setShowModal(false);
      setShowPwModal(true);
    } catch (err) {
      setError(err.response?.data?.message || "Could not reset password");
    } finally {
      setLoading(false);
    }
  };


  // Client-side visual filter (purely UX)
  const [departmentFilter, filterDepartment] = useState("");
  const visibleEmployees = (employees || []).filter((e) => {
    if (departmentFilter && departmentFilter !== e.department) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      (e.name || "").toLowerCase().includes(q) ||
      (e.email || "").toLowerCase().includes(q) ||
      (e.phone || "").toLowerCase().includes(q) ||
      (e.designation || "").toLowerCase().includes(q) ||
      (e.department || "").toLowerCase().includes(q) ||
      (e.location || "").toLowerCase().includes(q)
    );
  });

  return (
    <ProtectedRoute roles={["Admin", "HR"]}>
      <div className="emp-master-pro">
        <Container className="hr-employee-master-container">
          {/* Header */}
          <div className="emp-header">
            <div className="emp-header__left">
              <h2 className="emp-title">Employee directory</h2>
              <p className="emp-subtitle">
                {employees.length} employee{employees.length === 1 ? "" : "s"}
              </p>
            </div>
            <div className="emp-header__right">
              <InputGroup className="emp-search">
                <Form.Control
                  aria-label="Search employees"
                  placeholder="Name, email or department"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  disabled={!received}
                />
              </InputGroup>
              <Button
                className="emp-btn-primary"
                onClick={handleAdd}
                disabled={loading}
              >
                + Add Employee
              </Button>
            </div>
          </div>

          {/* Alerts */}
          {error && (
            <Alert variant="danger" className="emp-alert">
              {error} <Button disabled={loading} variant="light" onClick={()=>fetchData(true)}>Retry</Button>
            </Alert>
          )}

          <div className="directory-filters">
            <Form.Select
              value={departmentFilter}
              aria-label="Department filter"
              onChange={(e) => filterDepartment(e.target.value)}
            >
              <option value="">All departments</option>
              {[...new Set(employees.map((e) => e.department).filter(Boolean))]
                .sort()
                .map((d) => (
                  <option key={d}>{d}</option>
                ))}
            </Form.Select>
            <span aria-live="polite">
              {visibleEmployees.length} of {employees.length} shown
            </span>
            {(search || departmentFilter) && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  filterDepartment("");
                }}
              >
                Clear filters
              </button>
            )}
          </div>
          {/* Table */}
          <div className="emp-card emp-table-card">
            <div className="emp-card__body no-x-scroll">
              <div className="table-wrap">
                <Table
                  hover
                  responsive="sm"
                  className="hr-employee-master-table m-0"
                >
                  <thead>
                    <tr>
                      <th>Employee / contact</th>
                      <th>Designation / department</th>
                      <th>Location</th>
                      <th>Reporting manager</th>
                      <th>Role / status</th>
                      <th className="text-end">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleEmployees.length ? (
                      visibleEmployees.map((employee) => (
                        <tr key={employee._id}>
                          <td>
                            <span className="staff-monogram" aria-hidden="true">
                              {employee.name
                                ?.trim()
                                .split(/\s+/)
                                .slice(0, 2)
                                .map((n) => n[0])
                                .join("")}
                            </span>
                            <strong>{employee.name}</strong>
                            <small className="d-block text-muted">
                              {employee.email}
                            </small>
                            <small>{employee.phone}</small>
                          </td>
                          <td>
                            {employee.designation}
                            <small className="d-block text-muted">
                              {employee.department}
                            </small>
                          </td>
                          <td data-label="Location">{employee.location}</td>
                          <td data-label="Reports to">
                            {names.get(employee.managerUserId) ||
                              (employee.managerUserId
                                ? "Unavailable manager"
                                : "Unassigned")}
                          </td>
                          <td data-label="Role">
                            <Badge bg="light" text="dark">
                              {employee.userId?.role || "No login"}
                            </Badge>
                            {employee.userId && (
                              <small className="d-block text-muted">
                                {employee.userId.disabled
                                  ? "Disabled"
                                  : "Active"}
                                {employee.userId.duty
                                  ? ` · ${employee.userId.duty}`
                                  : ""}
                              </small>
                            )}
                          </td>
                          <td className="text-end">
                            <div className="d-inline-flex gap-2">
                              <Button
                                variant="outline-secondary"
                                size="sm"
                                className="emp-btn-outline"
                                onClick={() => handleEdit(employee)}
                                disabled={
                                  loading ||
                                  (user.role !== "Admin" &&
                                    ["Admin", "HR"].includes(
                                      employee.userId?.role,
                                    ))
                                }
                              >
                                Edit
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan="6" className="text-center text-muted py-4">
                          {!received && loading ? 'Opening directory…' : 'No employees found'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </Table>
              </div>
            </div>
          </div>

          <details className="emp-card mt-3 p-3">
            <summary className="fw-semibold">Reporting hierarchy</summary>
            {employees
              .filter(
                (e) =>
                  e.userId?.role &&
                  ["Manager", "Admin", "HR"].includes(e.userId.role),
              )
              .map((manager) => {
                const reports = reportsByManager.get(manager.userId._id) || [];
                return (
                  <div className="py-2 border-bottom" key={manager._id}>
                    <strong>{manager.name}</strong>
                    <small className="text-muted ms-2">
                      {manager.designation} · {manager.department} ·{" "}
                      {reports.length} direct reports
                    </small>
                    <div className="ps-3 mt-1">
                      {reports.map((e) => (
                        <div key={e._id}>
                          {e.name}{" "}
                          <small className="text-muted">
                            — {e.designation}
                          </small>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            <div className="pt-2">
              <strong>Unassigned employees</strong>
              <div className="ps-3">
                {employees
                  .filter((e) => !e.managerUserId)
                  .map((e) => (
                    <div key={e._id}>
                      {e.name}{" "}
                      <small className="text-muted">— {e.designation}</small>
                    </div>
                  ))}
              </div>
            </div>
          </details>

          {analytics.length > 0 && (
            <section className="departments emp-card mt-3 p-3">
              <h2>People by department</h2>
              <div>
                {analytics
                  .sort((a, b) => b.count - a.count)
                  .map(({ _id, count }) => (
                    <button
                      key={_id || "empty"}
                      disabled={!_id}
                      aria-pressed={!!_id && departmentFilter === _id}
                      onClick={() => {
                        filterDepartment(departmentFilter === _id ? "" : _id);
                        setSearch("");
                        document
                          .querySelector(".directory-filters")
                          ?.scrollIntoView({ block: "start" });
                      }}
                    >
                      <span>{_id || "Unassigned"}</span>
                      <b>{count}</b>
                      <progress
                        value={count}
                        max={employees.length}
                        aria-label={_id || "Unassigned"}
                      />
                    </button>
                  ))}
              </div>
            </section>
          )}

          {/* Add/Edit Employee Modal */}
          <Modal
            show={showModal}
            onHide={() => {
              setShowModal(false);
              setEditingId(null);
            }}
            className="hr-employee-master-modal emp-modal"
            size="lg"
            scrollable
            aria-labelledby="employee-dialog-title"
            centered
          >
            <Modal.Header closeButton className="emp-modal__header">
              <Modal.Title id="employee-dialog-title">
                {editingId ? "Edit Employee" : "Add Employee"}
              </Modal.Title>
            </Modal.Header>
            <Modal.Body className="emp-modal__body">
              {error && <Alert variant="danger">{error}</Alert>}
              <Form id="employee-profile-form" onSubmit={handleSubmit}>
                <Row className="g-3">
                  <Col md={6}>
                    <Form.Group controlId="employee-name">
                      <Form.Label>Name</Form.Label>
                      <Form.Control
                        name="name"
                        value={formData.name}
                        onChange={handleChange}
                        required
                        placeholder="Enter name"
                        disabled={loading}
                      />
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group controlId="employee-email">
                      <Form.Label>Email</Form.Label>
                      <Form.Control
                        name="email"
                        type="email"
                        value={formData.email}
                        onChange={handleChange}
                        required
                        placeholder="Enter email"
                        disabled={loading}
                      />
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group controlId="employee-phone">
                      <Form.Label>Phone</Form.Label>
                      <Form.Control
                        name="phone"
                        value={formData.phone}
                        onChange={handleChange}
                        placeholder="Enter phone"
                        disabled={loading}
                      />
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group controlId="employee-location">
                      <Form.Label>Location</Form.Label>
                      <Form.Control
                        list="employee-locations"
                        name="location"
                        value={formData.location}
                        onChange={handleChange}
                        required
                        maxLength={120}
                        disabled={loading}
                      />
                      <datalist id="employee-locations">
                        {locations.map((name) => (
                          <option key={name} value={name} />
                        ))}
                      </datalist>
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group controlId="employee-department">
                      <Form.Label>Department</Form.Label>
                      <Form.Select
                        name="department"
                        value={formData.department}
                        onChange={handleChange}
                        required
                        disabled={loading}
                      >
                        <option value="">Select department</option>
                        {departments.map((d) => (
                          <option key={d.name}>{d.name}</option>
                        ))}
                      </Form.Select>
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group controlId="employee-designation">
                      <Form.Label>Designation</Form.Label>
                      <Form.Select
                        name="designation"
                        value={formData.designation}
                        onChange={handleChange}
                        required
                        disabled={loading || !formData.department}
                      >
                        <option value="">
                          {formData.department
                            ? "Select designation"
                            : "Select a department first"}
                        </option>
                        {[...designationOptions].map((name) => (
                          <option key={name}>{name}</option>
                        ))}
                      </Form.Select>
                      {formData.department && !designationOptions.size && (
                        <Form.Text>
                          Add a designation for this department in Organization
                          Structure.
                        </Form.Text>
                      )}
                    </Form.Group>
                  </Col>

                  <Col xs={12}>
                    <Form.Group controlId="employee-manager">
                      <Form.Label>Reporting manager</Form.Label>
                      <Form.Select
                        name="managerUserId"
                        value={formData.managerUserId}
                        onChange={handleChange}
                        disabled={loading}
                      >
                        <option value="">Unassigned</option>
                        {formData.managerUserId &&
                          !managerOptions.some(
                            (m) => m._id === formData.managerUserId,
                          ) && (
                            <option value={formData.managerUserId} disabled>
                              Previous manager — no longer eligible
                            </option>
                          )}
                        {managerOptions.map((m) => (
                          <option key={m._id} value={m._id}>
                            {m.name} — {m.designation || m.role}
                            {m.department ? ` · ${m.department}` : ""}
                          </option>
                        ))}
                      </Form.Select>
                      <Form.Text>
                        Active manager-level or higher designations in this
                        company only. Same-department managers appear first.
                        Leave unassigned if no suitable manager exists.
                      </Form.Text>
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group controlId="employee-role">
                      <Form.Label>System role (automatic)</Form.Label>
                      <Form.Control
                        readOnly
                        value={
                          formData.designation
                            ? automaticRole
                            : "Select designation first"
                        }
                      />
                      <Form.Text>
                        Standard access follows the designation. HR access is a
                        separate administrator-only privilege.
                      </Form.Text>
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group controlId="employee-status">
                      <Form.Label>Account status</Form.Label>
                      <Form.Select
                        value={formData.disabled ? "disabled" : "active"}
                        disabled={
                          loading ||
                          !editingId ||
                          protectedAccount ||
                          user.role !== "Admin"
                        }
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            disabled: e.target.value === "disabled",
                          }))
                        }
                      >
                        <option value="active">Active</option>
                        <option value="disabled">Disabled</option>
                      </Form.Select>
                      <Form.Text>
                        {editingId
                          ? "Manage the employee login here."
                          : "Login is created automatically when saved."}
                      </Form.Text>
                    </Form.Group>
                  </Col>
                  {user.role === "Admin" && !protectedAccount && (
                    <Col xs={12}>
                      <details>
                        <summary>Additional access (optional)</summary>
                        <div className="pt-2">
                          <Form.Check
                            id="employee-hr-access"
                            type="checkbox"
                            label="Grant HR administration access"
                            checked={formData.hrAccess}
                            onChange={(e) =>
                              setFormData((prev) => ({
                                ...prev,
                                hrAccess: e.target.checked,
                                duty: "",
                              }))
                            }
                            disabled={loading}
                          />
                          <Form.Group
                            className="mt-2"
                            controlId="employee-duty"
                          >
                            <Form.Label>Specialist access profile</Form.Label>
                            <Form.Select
                              value={
                                accessProfiles.some(
                                  (p) =>
                                    p.name === formData.duty &&
                                    p.role === automaticRole,
                                )
                                  ? formData.duty
                                  : ""
                              }
                              onChange={(e) =>
                                setFormData((prev) => ({
                                  ...prev,
                                  duty: e.target.value,
                                }))
                              }
                              disabled={loading}
                            >
                              <option value="">Standard access only</option>
                              {accessProfiles
                                .filter((p) => p.role === automaticRole)
                                .map((p) => (
                                  <option key={p.name}>{p.name}</option>
                                ))}
                            </Form.Select>
                          </Form.Group>
                        </div>
                      </details>
                    </Col>
                  )}
                  {editingId && original?.userId?.modules?.length > 0 && (
                    <Col xs={12}>
                      <Form.Label>Current module access</Form.Label>
                      <div className="emp-modules-wrap">
                        {original.userId.modules.map((m) => (
                          <Badge key={m} bg="light" text="dark">
                            {moduleLabel(m)}
                          </Badge>
                        ))}
                      </div>
                      <Form.Text>
                        Standard role access updates automatically on save;
                        existing specialist access is retained when compatible.
                      </Form.Text>
                    </Col>
                  )}
                  {editingId &&
                    user.role === "Admin" &&
                    original?.userId &&
                    !original.userId.disabled &&
                    !protectedAccount && (
                      <Col xs={12}>
                        <Button
                          type="button"
                          variant="outline-secondary"
                          size="sm"
                          onClick={resetPassword}
                          disabled={loading}
                        >
                          Reset password
                        </Button>
                      </Col>
                    )}
                </Row>
              </Form>
            </Modal.Body>
            <Modal.Footer>
              <Button
                variant="outline-secondary"
                onClick={() => setShowModal(false)}
                disabled={loading}
              >
                Cancel
              </Button>
              <Button
                form="employee-profile-form"
                type="submit"
                className="emp-btn-primary"
                disabled={loading}
              >
                {loading ? "Saving…" : "Save"}
              </Button>
            </Modal.Footer>
          </Modal>

          {/* Temporary Password Modal */}
          <Modal
            show={showPwModal}
            onHide={() => setShowPwModal(false)}
            centered
            className="emp-modal"
          >
            <Modal.Header closeButton className="emp-modal__header">
              <Modal.Title>Employee initial password</Modal.Title>
            </Modal.Header>
            <Modal.Body className="emp-modal__body">
              <Alert variant="warning" className="emp-alert-soft">
                Share the initial password privately. The employee signs in with
                their work email and changes it on first login, within seven
                days.
              </Alert>
              <div className="mb-2">
                <strong>Name:</strong> {pwInfo.name || "-"}
              </div>
              <div className="mb-2">
                <strong>Email:</strong> {pwInfo.email || "-"}
              </div>
              <div className="mb-3">
                <strong>Initial password:</strong>{" "}
                <code style={{ userSelect: "all" }}>
                  {pwInfo.password || "-"}
                </code>
              </div>
              <Button
                variant="outline-secondary"
                className="emp-btn-outline"
                onClick={() => copyToClipboard(pwInfo.password)}
              >
                Copy initial password
              </Button>
            </Modal.Body>
            <Modal.Footer className="emp-modal__footer">
              <Button
                variant="primary"
                className="emp-btn-primary"
                onClick={() => setShowPwModal(false)}
              >
                Done
              </Button>
            </Modal.Footer>
          </Modal>
        </Container>
      </div>
    </ProtectedRoute>
  );
};

export default EmployeeMasterPage;
