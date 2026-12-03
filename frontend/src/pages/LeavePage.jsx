import { apiBase } from '../api';
import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  Container, Card, Table, Button, Form, Alert, Modal, Row, Col, Badge, Spinner,
} from 'react-bootstrap';
import axios from 'axios';
import ProtectedRoute from '../components/ProtectedRoute';
import { AuthContext } from '../context/authContext';

import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Title as ChartTitle,
  Tooltip,
  Legend,
} from 'chart.js';
import { Bar } from 'react-chartjs-2';

import '../styles/LeavePage.css'; // <-- new scoped stylesheet (all rules under .leave-corp)

ChartJS.register(CategoryScale, LinearScale, BarElement, ChartTitle, Tooltip, Legend);

const api = (p) => `${apiBase}${p}`;
const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });

const LEAVE_TYPES = [
  { key: 'casual', label: 'Casual' },
  { key: 'sick', label: 'Sick' },
  { key: 'maternity', label: 'Maternity' },
];

const STATUS_BADGE = {
  Pending: 'secondary',
  HR_Approved: 'info',
  Manager_Approved: 'success',
  Rejected: 'danger',
};

export default function LeavePage() {
  const { user } = useContext(AuthContext) || {};
  const role = user?.role || '';
  const canApproveHR = role === 'Admin' || role === 'HR';
  const canApproveManager = role === 'Admin' || role === 'Manager';
  const isEmployee = role === 'Employee' || role === 'Manager';

  // core data
  const [leaves, setLeaves] = useState([]);
  const [balances, setBalances] = useState([]);
  const [analytics, setAnalytics] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [locations, setLocations] = useState([]);
  const [employeeMe, setEmployeeMe] = useState(null);

  // ui state
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [adjust, setAdjust] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  // filters
  const [fStatus, setFStatus] = useState('');
  const [fType, setFType] = useState('');

  // holidays
  const [holidays, setHolidays] = useState([]);
  const [holidayLoc, setHolidayLoc] = useState('');

  // apply modal
  const [showApply, setShowApply] = useState(false);
  const [applyForm, setApplyForm] = useState({
    employeeId: '',
    leaveType: '',
    startDate: '',
    endDate: '',
    reason: '',
  });

  const resetApplyForm = () =>
    setApplyForm({ employeeId: '', leaveType: '', startDate: '', endDate: '', reason: '' });

  const filteredLeaves = useMemo(
    () =>
      (leaves || []).filter((l) => {
        if (fStatus && l.status !== fStatus) return false;
        if (fType && l.leaveType !== fType) return false;
        return true;
      }),
    [leaves, fStatus, fType]
  );

  // data loaders
  const loadCore = async () => {
    setLoading(true);
    setError('');
    try {
      const [leavesRes, balancesRes] = await Promise.all([
        axios.get(api('/api/leaves'), authHeaders()),
        axios.get(api('/api/leaves/balance'), authHeaders()),
      ]);
      setLeaves(Array.isArray(leavesRes.data) ? leavesRes.data : []);
      setBalances(Array.isArray(balancesRes.data) ? balancesRes.data : []);
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to load leaves');
    } finally {
      setLoading(false);
    }
  };

  const loadSupp = useCallback(async () => {
    try {
      if (isEmployee) {
        const res = await axios.get(api('/api/employees/me'), authHeaders());
        setEmployeeMe(res.data || null);
        if (res?.data?.location) setHolidayLoc(res.data.location);
      } else {
        const res = await axios.get(api('/api/employees'), authHeaders());
        setEmployees(Array.isArray(res.data) ? res.data : []);
      }
    } catch { /* Keep the page usable when supplemental data is unavailable. */ }
    try {
      const res = await axios.get(api('/api/org-structure/locations'), authHeaders());
      setLocations(Array.isArray(res.data) ? res.data : []);
    } catch { /* Keep the page usable when supplemental data is unavailable. */ }
    try {
      if (role === 'Admin' || role === 'HR') {
        const res = await axios.get(api('/api/leaves/analytics'), authHeaders());
        setAnalytics(Array.isArray(res.data) ? res.data : []);
      }
    } catch { /* Keep the page usable when supplemental data is unavailable. */ }
  }, [isEmployee, role]);

  const loadHolidays = useCallback(async () => {
    try {
      const from = new Date();
      const to = new Date();
      to.setDate(to.getDate() + 60);
      const params = [];
      params.push(`from=${from.toISOString().slice(0, 10)}`);
      params.push(`to=${to.toISOString().slice(0, 10)}`);
      if (holidayLoc) params.push(`location=${encodeURIComponent(holidayLoc)}`);
      const res = await axios.get(api(`/api/holidays?${params.join('&')}`), authHeaders());
      setHolidays(Array.isArray(res.data) ? res.data : []);
    } catch {
      setHolidays([]);
    }
  }, [holidayLoc]);

  useEffect(() => { loadCore(); }, []);
  useEffect(() => { loadSupp(); }, [loadSupp]);
  useEffect(() => { loadHolidays(); }, [loadHolidays]);

  // apply
  const openApply = () => {
    resetApplyForm();
    if (isEmployee && employeeMe?._id) setApplyForm((p) => ({ ...p, employeeId: employeeMe._id }));
    setShowApply(true);
  };
  const onChangeApply = (e) => setApplyForm({ ...applyForm, [e.target.name]: e.target.value });

  const submitApply = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMsg('');
    try {
      const payload = { ...applyForm, isHalfDay: !!applyForm.halfDaySession };
      if (payload.isHalfDay) payload.endDate = payload.startDate;
      if (!payload.employeeId && isEmployee && employeeMe?._id) {
        payload.employeeId = employeeMe._id;
      }
      await axios.post(api('/api/leaves'), payload, authHeaders());
      setMsg('Leave request submitted.');
      setShowApply(false);
      resetApplyForm();
      await loadCore();
    } catch (e2) {
      setError(e2?.response?.data?.message || 'Failed to submit leave');
    } finally {
      setBusy(false);
    }
  };

  // approvals
  const approveHR = async (id) => {
    setBusy(true); setError(''); setMsg('');
    try { await axios.put(api(`/api/leaves/${id}`), { status: 'HR_Approved' }, authHeaders()); setMsg('Leave HR Approved'); await loadCore(); }
    catch (e) { setError(e?.response?.data?.message || 'HR approval failed'); }
    finally { setBusy(false); }
  };

  const approveManager = async (id) => {
    setBusy(true); setError(''); setMsg('');
    try { await axios.put(api(`/api/leaves/${id}`), { status: 'Manager_Approved' }, authHeaders()); setMsg('Leave Manager Approved'); await loadCore(); }
    catch (e) { setError(e?.response?.data?.message || 'Manager approval failed'); }
    finally { setBusy(false); }
  };

  const rejectLeave = async (id) => {
    const decisionNote = window.prompt('Reason for rejecting this leave')?.trim();
    if (!decisionNote) return;
    setBusy(true); setError(''); setMsg('');
    try { await axios.put(api(`/api/leaves/${id}`), { status: 'Rejected', decisionNote }, authHeaders()); setMsg('Leave Rejected'); await loadCore(); }
    catch (e) { setError(e?.response?.data?.message || 'Rejection failed'); }
    finally { setBusy(false); }
  };

  const myBalance = useMemo(() => {
    if (isEmployee && employeeMe?._id) {
      return (balances || []).find((b) => String(b.employeeId) === String(employeeMe._id));
    }
    return null;
  }, [balances, employeeMe, isEmployee]);

  return (
    <ProtectedRoute roles={['Admin','HR','Manager','Employee']} modules={['LeaveManagement']}>
      <div className="leave-corp">
        <Container className="leave-corp__container">
          {/* Header */}
          <div className="leave-corp__header">
            <div>
              <h2 className="leave-corp__title">Leave Management</h2>
              
            </div>
            {(isEmployee || role === 'HR' || role === 'Admin') && (
              <Button className="leave-corp__btn-primary" onClick={openApply} disabled={busy}>
                Apply Leave
              </Button>
            )}
          </div>

          {/* Alerts */}
          {error && <Alert variant="danger" className="leave-corp__alert">{error}</Alert>}
          {msg && <Alert variant="success" className="leave-corp__alert">{msg}</Alert>}

          <Row className="g-3">
            {/* Left: Requests */}
            <Col lg={8}>
              <Card className="leave-corp__card">
                <Card.Header className="leave-corp__card-header">
                  <div className="d-flex flex-wrap gap-2 align-items-center justify-content-between">
                    <span className="fw-semibold">Leave Requests</span>
                    <div className="leave-filters">
                      <Form.Select
                        aria-label="Filter by leave type" value={fType}
                        onChange={(e)=>setFType(e.target.value)}
                        className="leave-corp__select"
                        disabled={loading}
                      >
                        <option value="">All Types</option>
                        {LEAVE_TYPES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
                      </Form.Select>
                      <Form.Select
                        aria-label="Filter by leave status" value={fStatus}
                        onChange={(e)=>setFStatus(e.target.value)}
                        className="leave-corp__select"
                        disabled={loading}
                      >
                        <option value="">All Status</option>
                        <option value="Pending">Pending</option>
                        <option value="HR_Approved">HR Approved</option>
                        <option value="Manager_Approved">Manager Approved</option>
                        <option value="Rejected">Rejected</option><option value="Withdrawn">Withdrawn</option>
                      </Form.Select>
                    </div>
                  </div>
                </Card.Header>
                <Card.Body>
                  {loading ? (
                    <div className="text-center py-4"><Spinner animation="border" /></div>
                  ) : (
                    <div className="leave-corp__table-wrap">
                      <Table bordered responsive hover className="leave-corp__table m-0">
                        <thead>
                          <tr>
                            <th>Employee</th>
                            <th>Type</th>
                            <th>Period</th>
                            <th>Reason</th>
                            <th>Status</th>
                            <th style={{ width: 240 }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredLeaves.length ? filteredLeaves.map(l => (
                            <tr key={l._id}>
                              <td>
                                <div className="fw-semibold">{l.employeeId?.name || '—'}</div>
                                <div className="small text-muted">
                                  {l.employeeId?.department || ''} {l.employeeId?.location ? `• ${l.employeeId.location}` : ''}
                                </div>
                              </td>
                              <td className="text-capitalize">{l.leaveType}</td>
                              <td>{new Date(l.startDate).toLocaleDateString()} — {new Date(l.endDate).toLocaleDateString()}</td>
                              <td>{l.reason}{l.isHalfDay && <div className="small text-muted">{l.halfDaySession}</div>}{l.decisionNote && <div className="small text-danger">Reviewer: {l.decisionNote}</div>}</td>
                              <td><Badge bg={STATUS_BADGE[l.status] || 'secondary'}>{l.status}</Badge></td>
                              <td>
                                {l.status === 'Pending' && l.employeeId?._id === user.employeeId && <Button size="sm" variant="outline-secondary" disabled={busy}
                                  onClick={async () => {
                                    setBusy(true);
                                    try { await axios.post(api('/api/leaves/' + l._id + '/withdraw'), {}, authHeaders()); await loadCore(); setMsg('Leave withdrawn.'); }
                                    catch (e) { setError(e.response?.data?.message || 'Withdrawal failed'); } finally { setBusy(false); }
                                  }}>Withdraw</Button>}
                                {(canApproveHR && l.status === 'Pending' && l.employeeId?._id !== user.employeeId) && (
                                  <>
                                    <Button size="sm" className="me-2 leave-corp__btn-outline" onClick={()=>approveHR(l._id)} disabled={busy}>HR Approve</Button>
                                    <Button size="sm" variant="outline-danger" onClick={()=>rejectLeave(l._id)} disabled={busy}>Reject</Button>
                                  </>
                                )}
                                {(canApproveManager && l.status === 'HR_Approved') && (
                                  <>
                                    <Button size="sm" className="me-2 leave-corp__btn-outline" onClick={()=>approveManager(l._id)} disabled={busy}>Manager Approve</Button>
                                    <Button size="sm" variant="outline-danger" onClick={()=>rejectLeave(l._id)} disabled={busy}>Reject</Button>
                                  </>
                                )}
                                {!((canApproveHR && l.status==='Pending') || (canApproveManager && l.status==='HR_Approved')) && (
                                  <span className="text-muted small">—</span>
                                )}
                              </td>
                            </tr>
                          )) : (
                            <tr><td colSpan="6">No leave requests</td></tr>
                          )}
                        </tbody>
                      </Table>
                    </div>
                  )}
                </Card.Body>
              </Card>
            </Col>

            {/* Right: Balances, Holidays, Analytics */}
            <Col lg={4}>
              <Card className="leave-corp__card mb-3">
                <Card.Header className="leave-corp__card-header">{isEmployee ? 'My Leave Balance' : 'Leave Balances'}</Card.Header>
                <Card.Body>
                  {isEmployee && myBalance ? (
                    <div className="d-flex flex-column gap-2">
                      <div>Casual: <Badge bg="secondary">{myBalance.casual}</Badge></div>
                      <div>Sick: <Badge bg="secondary">{myBalance.sick}</Badge></div>
                      <div>Maternity: <Badge bg="secondary">{myBalance.maternity}</Badge></div>
                    </div>
                  ) : !isEmployee ? (
                    <div className="leave-corp__table-wrap">
                      <Table size="sm" bordered responsive className="leave-corp__table m-0">
                        <thead><tr><th>Name</th><th>Casual</th><th>Sick</th><th>Maternity</th><th>Action</th></tr></thead>
                        <tbody>
                          {(balances || []).length ? balances.map(b => (
                            <tr key={b.employeeId}>
                              <td>{b.name}</td><td>{b.casual}</td><td>{b.sick}</td><td>{b.maternity}</td><td>{b.employeeId !== user.employeeId &&
                                <Button size="sm" variant="outline-secondary" onClick={() => setAdjust(b)}>Adjust</Button>}</td>
                            </tr>
                          )) : (<tr><td colSpan="4">No data</td></tr>)}
                        </tbody>
                      </Table>
                    </div>
                  ) : <div className="text-muted">No balance found</div>}
                </Card.Body>
              </Card>

              <Card className="leave-corp__card mb-3">
                <Card.Header className="leave-corp__card-header d-flex justify-content-between align-items-center">
                  <span>Upcoming Holidays (60 days)</span>
                  <Form.Select
                    size="sm"
                    value={holidayLoc}
                    onChange={(e)=>setHolidayLoc(e.target.value)}
                    className="leave-corp__select leave-corp__select--sm"
                  >
                    <option value="">{isEmployee ? (employeeMe?.location ? `Only: ${employeeMe.location}` : 'All Locations') : 'All Locations'}</option>
                    {!isEmployee && locations.map(l => <option key={l._id} value={l.name}>{l.name}</option>)}
                  </Form.Select>
                </Card.Header>
                <Card.Body>
                  {holidays.length ? (
                    <ul className="mb-0 leave-corp__list">
                      {holidays.map(h => (
                        <li key={h._id} className="leave-corp__list-item">
                          <strong>{new Date(h.date).toLocaleDateString()}</strong> — {h.name}
                          {h.location ? ` (${h.location})` : ''}{h.isOptional ? ' • Optional' : ''}
                        </li>
                      ))}
                    </ul>
                  ) : <div className="text-muted">No upcoming holidays</div>}
                </Card.Body>
              </Card>

              {(role === 'Admin' || role === 'HR') && (
                <Card className="leave-corp__card mb-3">
                  <Card.Header className="leave-corp__card-header">Leave Analytics</Card.Header>
                  <Card.Body>
                    {(analytics || []).length ? (
                      <Bar
                        data={{
                          labels: analytics.map(a => a._id),
                          datasets: [{
                            label: 'Requests',
                            data: analytics.map(a => a.count),
                            backgroundColor: '#cfe2ff',
                            borderColor: '#9ec5fe',
                            borderWidth: 1,
                          }],
                        }}
                        options={{
                          responsive: true,
                          plugins: {
                            legend: { display: true, position: 'top' },
                            title: { display: true, text: 'Requests by Type' },
                          },
                          scales: { y: { beginAtZero: true } },
                        }}
                      />
                    ) : <div className="text-muted">No analytics</div>}
                  </Card.Body>
                </Card>
              )}
            </Col>
          </Row>

          {adjust && <Modal show onHide={() => setAdjust(null)} centered>
            <Modal.Header closeButton><Modal.Title>Adjust leave balance</Modal.Title></Modal.Header>
            <Form onSubmit={async event => {
              event.preventDefault();
              const values = new FormData(event.currentTarget), leaveType = values.get('leaveType');
              setBusy(true); setError('');
              try {
                await axios.put(api('/api/leaves/balance/' + adjust.employeeId), { leaveType, previous:adjust[leaveType],
                  remaining:Number(values.get('remaining')), reason:values.get('reason') }, authHeaders());
                setMsg('Leave balance updated.');
              } catch (error) { setError(error.response?.data?.message || 'Balance update failed'); }
              finally { setAdjust(null); setBusy(false); await loadCore(); }
            }}>
              <Modal.Body><p>{adjust.name}</p>
                <Form.Label htmlFor="balance-type">Leave type</Form.Label>
                <Form.Select id="balance-type" name="leaveType">{['casual','sick','maternity'].map(k => <option key={k} value={k}>{k} ({adjust[k]} days available)</option>)}</Form.Select>
                <Form.Label htmlFor="remaining-days" className="mt-3">New remaining days</Form.Label>
                <Form.Control id="remaining-days" type="number" name="remaining" min="0" step="0.5" required/>
                <Form.Label htmlFor="balance-reason" className="mt-3">Reason for adjustment</Form.Label>
                <Form.Control id="balance-reason" name="reason" maxLength={500} required/>
              </Modal.Body><Modal.Footer><Button type="submit" disabled={busy}>Save balance</Button></Modal.Footer>
            </Form></Modal>}

          {/* Apply Leave Modal */}
          <Modal show={showApply} onHide={()=>setShowApply(false)} centered className="leave-corp__modal">
            <Modal.Header closeButton><Modal.Title>Apply Leave</Modal.Title></Modal.Header>
            <Form onSubmit={submitApply}>
              <Modal.Body>
                {(role === 'Admin' || role === 'HR') && (
                  <Form.Group className="mb-3">
                    <Form.Label>Employee</Form.Label>
                    <Form.Select name="employeeId" value={applyForm.employeeId} onChange={onChangeApply} required>
                      <option value="">Select Employee</option>
                      {employees.map(e => <option key={e._id} value={e._id}>{e.name} — {e.email}</option>)}
                    </Form.Select>
                  </Form.Group>
                )}

                <Row className="g-2">
                  <Col md={6}>
                    <Form.Group className="mb-3">
                      <Form.Label>Leave Type</Form.Label>
                      <Form.Select name="leaveType" value={applyForm.leaveType} onChange={onChangeApply} required>
                        <option value="">Select Type</option>
                        {LEAVE_TYPES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
                      </Form.Select>
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group className="mb-3">
                      <Form.Label>Reason</Form.Label>
                      <Form.Control name="reason" value={applyForm.reason} onChange={onChangeApply} placeholder="Reason" required />
                    </Form.Group>
                  </Col>
                </Row>

                <Row className="g-2">
                  <Col md={6}>
                    <Form.Group className="mb-3">
                      <Form.Label>Start Date</Form.Label>
                      <Form.Control type="date" name="startDate" value={applyForm.startDate} onChange={onChangeApply} required />
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group className="mb-3">
                      <Form.Label>End Date</Form.Label>
                      <Form.Control type="date" name="endDate" disabled={!!applyForm.halfDaySession} value={applyForm.halfDaySession ? applyForm.startDate : applyForm.endDate} onChange={onChangeApply} required />
                    </Form.Group>
                  </Col>
                </Row>

                <Alert variant="info" className="mb-0">
                  Working days are counted automatically on the server, excluding weekends and configured holidays.
                </Alert>
              <Form.Group className="mt-3">
                  <Form.Label htmlFor="leave-duration">Duration</Form.Label>
                  <Form.Select id="leave-duration" name="halfDaySession" value={applyForm.halfDaySession || ''} onChange={onChangeApply}>
                    <option value="">Full day(s)</option><option>First Half</option><option>Second Half</option>
                  </Form.Select>
                </Form.Group>
              </Modal.Body>
              <Modal.Footer>
                <Button variant="outline-secondary" onClick={()=>setShowApply(false)} disabled={busy}>Cancel</Button>
                <Button type="submit" className="leave-corp__btn-primary" disabled={busy}>{busy ? 'Submitting…' : 'Submit'}</Button>
              </Modal.Footer>
            </Form>
          </Modal>
        </Container>
      </div>
    </ProtectedRoute>
  );
}
