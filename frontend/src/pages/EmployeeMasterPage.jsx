import { apiBase } from '../api';
import { useState, useEffect, useContext } from 'react';
import { Container, Table, Button, Modal, Form, Alert, Card, Badge, Row, Col, InputGroup } from 'react-bootstrap';
import { Bar } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
} from 'chart.js';

ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend);
import { AuthContext } from '../context/authContext';
import ProtectedRoute from '../components/ProtectedRoute';
import axios from 'axios';
import { motion as Motion } from 'framer-motion';
import '../styles/EmployeeMasterPage.css';

const ALL_MODULES = [
  'EmployeeMaster',
  'OrgStructure',
  'Attendance',
  'LeaveManagement',
  'Timesheets',
  'Recruitment',
  'Onboarding',
  'Holidays',
  'Shifts',
  'Payroll',
  'PerformanceEmployee',
];

const moduleLabel=name=>({EmployeeMaster:'Employee directory',OrgStructure:'Organization structure',LeaveManagement:'Leave management',PerformanceEmployee:'Performance reviews'}[name] || name.replace(/([a-z])([A-Z])/g,'$1 $2'));
const EmployeeMasterPage = () => {
  const { user } = useContext(AuthContext);
  const [employees, setEmployees] = useState([]);

  const [departments, setDepartments] = useState([]);

  const [locations, setLocations] = useState([]);
  const [users, setUsers] = useState([]);

  // UX helpers (no backend change)
  const [search, setSearch] = useState('');

  // Add/Edit employee modal
  const [showModal, setShowModal] = useState(false);
  const [formData, setFormData] = useState({
    name: '', email: '', phone: '', designation: '', department: '', location: '', userId: '', modules: ['Attendance','LeaveManagement','Timesheets','Payroll','Onboarding','Holidays','PerformanceEmployee'],
  });
  const [editingId, setEditingId] = useState(null);

  // Temporary password modal
  const [showPwModal, setShowPwModal] = useState(false);
  const [pwInfo, setPwInfo] = useState({ password: '', name: '', email: '' });

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (user) fetchData();
  }, [user]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem('token');
      const config = { headers: { Authorization: `Bearer ${token}` } };

      const [empRes,placement,userRes]=await Promise.all([
        axios.get(apiBase+'/api/employees',config),
        axios.get(apiBase+'/api/employees/placement-options',config),
        axios.get(apiBase+'/api/auth/users',config)
      ]);
      setEmployees(empRes.data);
      setDepartments(placement.data.departments);
      setLocations(placement.data.locations);
      setUsers(userRes.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to fetch data');
    } finally {
      setLoading(false);
    }
  };

  const handleChange = ({target:{name,value}}) => setFormData(prev=>({
    ...prev,[name]:value,...(name==='department' && {designation:''})
  }));
  const original=employees.find(employee=>employee._id===editingId);
  const designationOptions=new Set(departments.find(d=>d.name===formData.department)?.designations || []);
  if(original?.department===formData.department && original.designation) designationOptions.add(original.designation);
  const distribution=new Map();
  for(const employee of employees) distribution.set(employee.department,(distribution.get(employee.department)||0)+1);
  const analytics=Array.from(distribution,([_id,count])=>({_id,count}));

  const handleToggleModule = (m) => {
    setFormData((prev) => {
      const set = new Set(prev.modules || []);
      if (set.has(m)) set.delete(m); else set.add(m);
      return { ...prev, modules: Array.from(set) };
    });
  };

  // Users whose email exactly matches employee email (edit-only UX)
  const filteredUsers = (users || []).filter(
    (u) => (u?.email || '').toLowerCase() === (formData?.email || '').toLowerCase()
  );

  const copyToClipboard = async (text) => {
    try { await navigator.clipboard.writeText(text); alert('Copied!'); }
    catch {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); document.body.removeChild(ta); alert('Copied!');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = editingId ? `/api/employees/${editingId}` : '/api/employees';
      const method = editingId ? 'put' : 'post';

      const payload = { ...formData };
      if (!payload.department || !payload.designation) throw new Error('Select a department and designation.');
      if (!editingId) {
        delete payload.userId; // backend auto-create/link on create
      } else if (!payload.userId) {
        delete payload.userId;
      }

      const res = await axios[method](`${apiBase}${endpoint}`, payload, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      });

      if (!editingId && res?.data?.temporaryPassword) {
        const emp = res?.data?.employee || {};
        setPwInfo({
          password: res.data.temporaryPassword,
          name: emp?.name || payload.name || '',
          email: emp?.email || payload.email || '',
        });
        setShowPwModal(true);
      }

      await fetchData();
      setShowModal(false);
      setFormData({ name: '', email: '', phone: '', designation: '', department: '', location: '', userId: '', modules: ['Attendance','LeaveManagement','Timesheets','Payroll','Onboarding','Holidays','PerformanceEmployee'] });
      setEditingId(null);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Operation failed');
    } finally {
      setLoading(false);
    }
  };

  const handleAdd = () => {
    setError('');
    setEditingId(null);
    setFormData({ name: '', email: '', phone: '', designation: '', department: '', location: '', userId: '', modules: ['Attendance','LeaveManagement','Timesheets','Payroll','Onboarding','Holidays','PerformanceEmployee'] });
    setShowModal(true);
  };

  const handleEdit = (employee) => {
    setError('');
    setFormData({
      name: employee.name,
      email: employee.email,
      phone: employee.phone || '',
      designation: employee.designation,
      department: employee.department,
      location: employee.location,
      userId: employee.userId?._id || '',
      modules: employee.userId?.modules || [],
    });
    setEditingId(employee._id);
    setShowModal(true);
  };

  if (!user) return <div>Loading...</div>;

  // Client-side visual filter (purely UX)
  const visibleEmployees = (employees || []).filter((e) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      (e.name || '').toLowerCase().includes(q) ||
      (e.email || '').toLowerCase().includes(q) ||
      (e.phone || '').toLowerCase().includes(q) ||
      (e.designation || '').toLowerCase().includes(q) ||
      (e.department || '').toLowerCase().includes(q) ||
      (e.location || '').toLowerCase().includes(q)
    );
  });

  return (
    <ProtectedRoute roles={['Admin', 'HR']}>
      <div className="emp-master-pro">
        <Container className="hr-employee-master-container">

          {/* Header */}
          <div className="emp-header">
            <div className="emp-header__left">
              <h2 className="emp-title">Employee directory</h2>
              <p className="emp-subtitle">{employees.length} employee{employees.length===1?'':'s'}</p>
            </div>
            <div className="emp-header__right">
              <InputGroup className="emp-search">
                <Form.Control
                  placeholder="Search by name, email, dept, location…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  disabled={loading}
                />
              </InputGroup>
              <Button className="emp-btn-primary" onClick={handleAdd} disabled={loading}>
                + Add Employee
              </Button>
            </div>
          </div>

          {/* Alerts */}
          {error && <Alert variant="danger" className="emp-alert">{error}</Alert>}
          {loading && <Alert variant="info" className="emp-alert">Loading...</Alert>}

          {/* Table */}
          <div className="emp-card emp-table-card">
            <div className="emp-card__body no-x-scroll">
              <div className="table-wrap">
                <Table hover responsive="sm" className="hr-employee-master-table m-0">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Phone</th>
                      <th>Designation</th>
                      <th>Department</th>
                      <th>Location</th>
                      <th>User</th>
                      <th>Modules</th>
                      <th className="text-end">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleEmployees.length ? (
                      visibleEmployees.map((employee) => (
                        <tr key={employee._id}>
                          <td className="emp-cell-strong">{employee.name}</td>
                          <td>{employee.email}</td>
                          <td>{employee.phone || '-'}</td>
                          <td>{employee.designation}</td>
                          <td>{employee.department}</td>
                          <td>{employee.location}</td>
                          <td>{employee.userId?.email || 'N/A'}</td>
                          <td>
                            {(employee.userId?.modules || []).length
                              ? employee.userId.modules.map(m => <Badge bg="light" text="dark" key={m} className="emp-badge me-1">{moduleLabel(m)}</Badge>)
                              : '—'}
                          </td>
                          <td className="text-end">
                            <div className="d-inline-flex gap-2">
                              <Button variant="outline-secondary" size="sm" className="emp-btn-outline" onClick={() => handleEdit(employee)} disabled={loading}>
                                Edit
                              </Button>
                              <a className="btn btn-outline-secondary btn-sm" href="/directory">Access</a>
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan="9" className="text-center text-muted py-4">No employees found</td>
                      </tr>
                    )}
                  </tbody>
                </Table>
              </div>
            </div>
          </div>

          {/* Analytics */}
          <Row className="mt-4">
            <Col>
              <Card className="hr-employee-master-analytics-card emp-card">
                <Card.Header className="emp-card__header">
                  <div>
                    <h6 className="m-0">Employee Analytics</h6>
                    <small className="text-muted">Department-wise distribution</small>
                  </div>
                </Card.Header>
                <Card.Body className="emp-card__body">
                  {analytics.length ? (
                    <Bar
                      data={{
                        labels: analytics.map((item) => item._id),
                        datasets: [
                          {
                            label: 'Employees per Department',
                            data: analytics.map((item) => item.count),
                            backgroundColor: '#477e9f',
                            borderColor: '#305c79',
                            borderWidth: 1,
                            borderRadius: 6,
                            maxBarThickness: 42,
                          },
                        ],
                      }}
                      options={{
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: {
                          legend: { display: true, position: 'top' },
                          title: { display: false },
                        },
                        scales: {
                          y: { beginAtZero: true, grid: { drawBorder: false } },
                          x: { grid: { display: false } },
                        },
                      }}
                      height={280}
                    />
                  ) : (
                    <p className="text-muted m-0">No analytics data available</p>
                  )}
                </Card.Body>
              </Card>
            </Col>
          </Row>

          {/* Add/Edit Employee Modal */}
          <Modal
            show={showModal}
            onHide={() => { setShowModal(false); setEditingId(null); }}
            className="hr-employee-master-modal emp-modal" size="lg" scrollable aria-labelledby="employee-dialog-title"
            centered
          >
            <Modal.Header closeButton className="emp-modal__header">
              <Modal.Title id="employee-dialog-title">{editingId ? 'Edit Employee' : 'Add Employee'}</Modal.Title>
            </Modal.Header>
            <Modal.Body className="emp-modal__body">
              {error && <Alert variant="danger">{error}</Alert>}
              <Form id="employee-profile-form" onSubmit={handleSubmit}>
                <Row className="g-3">
                  <Col md={6}>
                    <Form.Group controlId="employee-name">
                      <Form.Label>Name</Form.Label>
                      <Form.Control name="name" value={formData.name} onChange={handleChange} required placeholder="Enter name" disabled={loading} />
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group controlId="employee-email">
                      <Form.Label>Email</Form.Label>
                      <Form.Control name="email" type="email" value={formData.email} onChange={handleChange} required placeholder="Enter email" disabled={loading} />
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group controlId="employee-phone">
                      <Form.Label>Phone</Form.Label>
                      <Form.Control name="phone" value={formData.phone} onChange={handleChange} placeholder="Enter phone" disabled={loading} />
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group controlId="employee-location"><Form.Label>Location</Form.Label>
                      <Form.Control list="employee-locations" name="location" value={formData.location} onChange={handleChange} required maxLength={120} disabled={loading}/>
                      <datalist id="employee-locations">{locations.map(name=><option key={name} value={name}/>)}</datalist>
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group controlId="employee-department"><Form.Label>Department</Form.Label>
                      <Form.Select name="department" value={formData.department} onChange={handleChange} required disabled={loading}>
                        <option value="">Select department</option>
                        {departments.map(d=><option key={d.name}>{d.name}</option>)}
                      </Form.Select>
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group controlId="employee-designation"><Form.Label>Designation</Form.Label>
                      <Form.Select name="designation" value={formData.designation} onChange={handleChange} required disabled={loading || !formData.department}>
                        <option value="">{formData.department?'Select designation':'Select a department first'}</option>
                        {[...designationOptions].map(name=><option key={name}>{name}</option>)}
                      </Form.Select>
                      {formData.department && !designationOptions.size && <Form.Text>Add a designation for this department in Organization Structure.</Form.Text>}
                    </Form.Group>
                  </Col>

                  {editingId && (
                    <Col xs={12}>
                      <Form.Group controlId="employee-account">
                        <Form.Label>User (must match employee email)</Form.Label>
                        <Form.Select
                          name="userId"
                          value={formData.userId}
                          onChange={handleChange}
                          disabled={loading}
                          title="Only users with the same email are shown"
                        >
                          <option value="">Select User (Optional)</option>
                          {filteredUsers.map((u) => (
                            <option key={u._id} value={u._id}>{u.email}</option>
                          ))}
                        </Form.Select>
                        {filteredUsers.length === 0 && (
                          <small className="text-muted">
                            No existing user with this email. Saving will auto-create a user for this employee.
                          </small>
                        )}
                      </Form.Group>
                    </Col>
                  )}

                  <Col md={12}>
                    <Form.Group>
                      <Form.Label>Modules Access</Form.Label>
                      <div className="emp-modules-wrap">
                        {ALL_MODULES.map(m => (
                          <Form.Check
                            key={m}
                            type="checkbox"
                            id={`mod-${m}`}
                            label={moduleLabel(m)}
                            checked={(formData.modules || []).includes(m)}
                            onChange={() => handleToggleModule(m)}
                            disabled={loading}
                          />
                        ))}
                      </div>
                      <small className="text-muted">Selected modules will be assigned to the employee’s login.</small>
                    </Form.Group>
                  </Col>
                </Row>

              </Form>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="outline-secondary" onClick={() => setShowModal(false)} disabled={loading}>Cancel</Button>
              <Button form="employee-profile-form" type="submit" className="emp-btn-primary" disabled={loading}>
                {loading ? 'Saving…' : 'Save'}
              </Button>
            </Modal.Footer>
          </Modal>

          {/* Temporary Password Modal */}
          <Modal show={showPwModal} onHide={() => setShowPwModal(false)} centered className="emp-modal">
            <Modal.Header closeButton className="emp-modal__header">
              <Modal.Title>Employee initial password</Modal.Title>
            </Modal.Header>
            <Modal.Body className="emp-modal__body">
              <Alert variant="warning" className="emp-alert-soft">
                Share the initial password privately. The employee signs in with their work email and changes it on first login, within seven days.
              </Alert>
              <div className="mb-2"><strong>Name:</strong> {pwInfo.name || '-'}</div>
              <div className="mb-2"><strong>Email:</strong> {pwInfo.email || '-'}</div>
              <div className="mb-3">
                <strong>Initial password:</strong>{' '}
                <code style={{ userSelect: 'all' }}>{pwInfo.password || '-'}</code>
              </div>
              <Button variant="outline-secondary" className="emp-btn-outline" onClick={() => copyToClipboard(pwInfo.password)}>Copy initial password</Button>
            </Modal.Body>
            <Modal.Footer className="emp-modal__footer">
              <Button variant="primary" className="emp-btn-primary" onClick={() => setShowPwModal(false)}>Done</Button>
            </Modal.Footer>
          </Modal>
        </Container>
      </div>
    </ProtectedRoute>
  );
};

export default EmployeeMasterPage;
