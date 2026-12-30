import { localDay } from '../localDate.mjs';
import { apiBase } from '../api';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Container, Card, Button, Form, Alert, Modal, Row, Col, Badge, Spinner,
} from 'react-bootstrap';
import axios from 'axios';
import { Link, useSearchParams } from 'react-router-dom';
import useQuietRefresh from '../components/useQuietRefresh';
import { ViewSwitch } from '../components/PersonalView';
import ProtectedRoute from '../components/ProtectedRoute';
import { AuthContext } from '../context/authContext';

import { lazy, Suspense } from 'react';
import '../styles/LeavePage.css';
import { LeaveSettings, RecordMaternity } from '../components/LeaveAdmin';
const Bar = lazy(() => import('../components/LeaveChart'));

const api = (p) => `${apiBase}${p}`;
const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });

const LEAVE_TYPES = [
  { key: 'casual', label: 'Casual' },
  { key: 'sick', label: 'Sick' },
  { key: 'maternity', label: 'Maternity' },
];

const statusLabels = {
  Pending: 'Awaiting manager',
  HR_Approved: 'Awaiting manager',
  Manager_Approved: 'Approved',
  Rejected: 'Rejected',
  Withdrawn: 'Withdrawn',
};
const dates = new Intl.DateTimeFormat('en-GB', { day:'numeric', month:'short', year:'numeric' });
const period = row => dates.formatRange(new Date(row.startDate), new Date(row.endDate));

export default function LeavePage() {
  const { user } = useContext(AuthContext) || {};
  const role = user?.role || '';
  const [params,setParams] = useSearchParams();
  const mine = role==='Employee' || params.get('view')==='mine';
  const canApproveHR = role === 'Admin' || role === 'HR';
  const isEmployee = mine || role==='Manager';
  const canListLocations = !isEmployee && canApproveHR && user.modules?.includes('OrgStructure');

  // core data
  const [leaves, setLeaves] = useState([]);
  const [balances, setBalances] = useState([]);
  const analytics = useMemo(() => {
    if (!canApproveHR || mine) return [];
    const counts = new Map();
    for (const row of leaves) counts.set(row.leaveType,(counts.get(row.leaveType)||0)+1);
    return Array.from(counts, ([_id,count])=>({_id,count}));
  },[leaves,canApproveHR,mine]);
  const [employees, setEmployees] = useState([]);
  const [maternityStaff, setMaternityStaff] = useState([]);
  const [dialog, setDialog] = useState('');
  const [locations, setLocations] = useState([]);
  const [employeeMe, setEmployeeMe] = useState(null);

  // ui state
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [rejecting, setRejecting] = useState(null);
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
        if (mine && String(l.employeeId?._id)!==String(user.employeeId)) return false;
        if (fStatus && (l.status === 'HR_Approved' ? 'Pending' : l.status) !== fStatus) return false;
        if (fType && l.leaveType !== fType) return false;
        return true;
      }),
    [leaves, fStatus, fType, mine, user.employeeId]
  );

  // data loaders
  const pending = useRef(null);
  const loadCore = useCallback(async () => {
    pending.current?.abort();
    const request = new AbortController(); pending.current = request;
    const config = { ...authHeaders(), signal:request.signal };
    try {
      const {data} = await axios.get(api('/api/leaves/workspace'),{
        ...config, params:{view:mine?'mine':'team'}
      });
      if (request.signal.aborted) return;
      setLeaves(data.leaves); setBalances(data.balances); setEmployees(data.employees); setMaternityStaff(data.maternityStaff || []);
      setEmployeeMe(user.employeeId ? {_id:user.employeeId,location:data.location} : null);
      setError('');
    } catch (e) {
      if (!request.signal.aborted) setError(e.response?.data?.message || 'Could not update leave requests.');
    } finally { if (!request.signal.aborted) setLoading(false); }
  },[mine,user.employeeId]);
  useQuietRefresh(loadCore,!busy && !dialog && !showApply && !adjust && !rejecting && !loading);

  useEffect(() => {
    setLoading(true);
    setLeaves([]); setBalances([]); setEmployeeMe(null); setEmployees([]);
    loadCore();
    return ()=>pending.current?.abort();
  }, [loadCore]);
  useEffect(() => {
    if (!canListLocations) return;
    const c = new AbortController();
    axios.get(api('/api/org-structure/locations'),{signal:c.signal})
      .then(({data})=>{if(!c.signal.aborted)setLocations(data)})
      .catch(()=>{});
    return ()=>c.abort();
  },[canListLocations]);
  useEffect(() => {
    const c = new AbortController(), from = new Date(), to = new Date();
    to.setDate(to.getDate()+60);
    axios.get(api('/api/holidays'),{
      params:{from:localDay(from),to:localDay(to),view:isEmployee?'mine':'team',
        location:!isEmployee && holidayLoc ? holidayLoc : undefined},
      signal:c.signal
    }).then(({data})=>{if(!c.signal.aborted)setHolidays(data)})
      .catch(()=>{if(!c.signal.aborted)setHolidays([])});
    return ()=>c.abort();
  },[isEmployee,holidayLoc]);

  // apply
  const openApply = () => {
    setError(''); setMsg(''); resetApplyForm();
    if (isEmployee && user.employeeId) setApplyForm(p=>({...p,employeeId:user.employeeId}));
    setShowApply(true);
  };
  const onChangeApply = (e) => {
    const { name, value } = e.target;
    setApplyForm(previous => {
      const next = { ...previous, [name]:value };
      if (name==='startDate' && (!previous.endDate || previous.endDate===previous.startDate || value > previous.endDate)) next.endDate = value;
      return next;
    });
  };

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
      setError(e2?.response?.data?.message || e2?.response?.data?.errors?.[0]?.msg || 'Failed to submit leave');
    } finally {
      setBusy(false);
    }
  };

  // approvals
  const approveManager = async (id) => {
    setBusy(true); setError(''); setMsg('');
    try { await axios.put(api(`/api/leaves/${id}`), { status: 'Manager_Approved' }, authHeaders()); setMsg('Leave approved.'); await loadCore(); }
    catch (e) { setError(e?.response?.data?.message || 'Manager approval failed'); }
    finally { setBusy(false); }
  };

  const rejectLeave = async (event) => {
    event.preventDefault();
    const decisionNote = new FormData(event.currentTarget).get('reason').trim();
    if (!decisionNote) {setError('Enter a reason for rejecting this request.'); return;}
    setBusy(true); setError(''); setMsg('');
    try {
      await axios.put(api('/api/leaves/' + rejecting._id), {status:'Rejected', decisionNote}, authHeaders());
      setRejecting(null); setMsg('Leave rejected.'); await loadCore();
    } catch (e) { setError(e.response?.data?.message || 'Rejection failed.'); }
    finally { setBusy(false); }
  };

  async function withdraw(id) {
    setBusy(true); setError(''); setMsg('');
    try {
      await axios.post(api('/api/leaves/' + id + '/withdraw'), {}, authHeaders());
      await loadCore(); setMsg('Leave withdrawn.');
    } catch (e) {setError(e.response?.data?.message || 'Withdrawal failed.');}
    finally {setBusy(false);}
  }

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
              <small className="section-kicker">{mine?'My workspace':'People operations'}</small><h1 className="leave-corp__title">Leave</h1>
              
            </div>
            <div className="workspace-actions">
              {role!=='Employee' && <ViewSwitch name="leave" mine={mine} disabled={busy} onChange={personal=>setParams(personal?{view:'mine'}:{},{replace:true})}/>}
              {!mine && role==='Admin' && <Button variant="outline-secondary" onClick={()=>setDialog('settings')}>Leave settings</Button>}
              {!mine && ['Admin','HR','Manager'].includes(role) && <Button variant="outline-secondary" onClick={()=>setDialog('maternity')}>Record maternity leave</Button>}
              {(!isEmployee || user.employeeId) && <Button className="leave-corp__btn-primary" onClick={openApply} disabled={busy}>Apply Leave</Button>}
              {mine && !user.employeeId && <Link to="/attendance">Set up employee profile</Link>}
            </div>
          </div>

          {/* Alerts */}
          {error && !rejecting && !adjust && !showApply && <Alert variant="danger" className="leave-corp__alert">{error}</Alert>}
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
                        {LEAVE_TYPES.filter(t => !mine || t.key !== 'maternity').map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
                      </Form.Select>
                      <Form.Select
                        aria-label="Filter by leave status" value={fStatus}
                        onChange={(e)=>setFStatus(e.target.value)}
                        className="leave-corp__select"
                        disabled={loading}
                      >
                        <option value="">All Status</option>
                        <option value="Pending">Awaiting manager</option>
                        <option value="Manager_Approved">Approved</option>
                        <option value="Rejected">Rejected</option><option value="Withdrawn">Withdrawn</option>
                      </Form.Select>
                    </div>
                  </div>
                </Card.Header>
                <Card.Body>
                  {loading ? (
                    <div className="text-center py-4"><Spinner animation="border" /></div>
                  ) : (
                    <div className="leave-feed">
                      {!filteredLeaves.length && <p className="text-muted m-0">No matching leave requests.</p>}
                      {filteredLeaves.map(row => {
                        const own = row.employeeId?._id === user.employeeId;
                        const review = !mine && !own && row.canDecide;
                        return <article className="leave-entry" key={row._id}>
                          <div className="leave-entry-heading">
                            <div>
                              <strong>{mine ? period(row) : row.employeeId?.name || 'Employee'}</strong>
                              {!mine && <small>{[row.employeeId?.department, row.employeeId?.location].filter(Boolean).join(' · ')}</small>}
                            </div>
                            <span className="leave-stage" data-status={row.status}>{statusLabels[row.status] || row.status}</span>
                          </div>
                          <div className="leave-info">
                            <strong>{row.leaveType}</strong>
                            {!mine && <span>{period(row)}</span>}
                            {row.isHalfDay && <span>{row.halfDaySession}</span>}
                          </div>
                          <p>{row.reason}</p>
                          {row.status !== 'Withdrawn' && row.approver && <p className="leave-flow">
                            {['Pending','HR_Approved'].includes(row.status) ? 'Waiting for ' : row.status === 'Rejected' ? 'Rejected. Manager: ' : 'Approved by '}<b>{row.approver}</b>
                          </p>}
                          {row.decisionNote && <p className="text-danger">Reviewer comment · {row.decisionNote}</p>}
                          {own && row.status==='Pending' && <Button size="sm" variant="outline-secondary" disabled={busy} onClick={()=>withdraw(row._id)}>Withdraw</Button>}
                          {review && <div className="leave-decision">
                            <Button size="sm" variant="outline-danger" disabled={busy} onClick={()=>{setError('');setRejecting(row);}}>Reject</Button>
                            <Button size="sm" disabled={busy} onClick={()=>approveManager(row._id)}>Approve leave</Button>
                          </div>}
                        </article>;
                      })}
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
                    </div>
                  ) : !isEmployee ? (
                    <div className="leave-balances">
                      {!balances.length && <span className="text-muted">No balances available.</span>}
                      {balances.map(b => (
                        <div className="leave-balance" key={b.employeeId}>
                          <div className="leave-entry-heading">
                            <strong>{b.name}</strong>
                            {b.employeeId !== user.employeeId && <Button size="sm" variant="outline-secondary" disabled={busy} onClick={()=>{setError('');setAdjust(b);}}>Adjust</Button>}
                          </div>
                          <div className="leave-info">{LEAVE_TYPES.map(t=>b[t.key] !== undefined && <span key={t.key}>{t.label} <b>{b[t.key]}</b></span>)}</div>
                        </div>
                      ))}
                    </div>
                  ) : <div className="text-muted">No balance found</div>}
                </Card.Body>
              </Card>

              <Card className="leave-corp__card mb-3">
                <Card.Header className="leave-corp__card-header d-flex justify-content-between align-items-center">
                  <span>Upcoming Holidays (60 days)</span>
                  {isEmployee ? <small>{employeeMe?.location}</small> : <Form.Select aria-label="Holiday location"
                    size="sm"
                    value={holidayLoc}
                    onChange={(e)=>setHolidayLoc(e.target.value)}
                    className="leave-corp__select leave-corp__select--sm"
                  >
                    <option value="">{isEmployee ? (employeeMe?.location ? `Only: ${employeeMe.location}` : 'All Locations') : 'All Locations'}</option>
                    {!isEmployee && locations.map(l => <option key={l._id} value={l.name}>{l.name}</option>)}
                  </Form.Select>}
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

              {!mine && (role === 'Admin' || role === 'HR') && (
                <Card className="leave-corp__card mb-3">
                  <Card.Header className="leave-corp__card-header">Leave Analytics</Card.Header>
                  <Card.Body>
                    {(analytics || []).length ? (
                      <Suspense fallback={null}><Bar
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
                      /></Suspense>
                    ) : <div className="text-muted">No analytics</div>}
                  </Card.Body>
                </Card>
              )}
            </Col>
          </Row>

          {dialog==='settings' && <LeaveSettings onClose={()=>setDialog('')} onSaved={text=>{setDialog('');setMsg(text);loadCore();}}/>}
          {dialog==='maternity' && <RecordMaternity people={maternityStaff} onClose={()=>setDialog('')} onSaved={text=>{setDialog('');setMsg(text);loadCore();}}/>}

          {adjust && <Modal show onHide={() => setAdjust(null)} centered>
            <Modal.Header closeButton><Modal.Title>Adjust leave balance</Modal.Title></Modal.Header>
            <Form onSubmit={async event => {
              event.preventDefault();
              const values = new FormData(event.currentTarget), leaveType = values.get('leaveType');
              setBusy(true); setError('');
              try {
                await axios.put(api('/api/leaves/balance/' + adjust.employeeId), { leaveType, previous:adjust[leaveType],
                  remaining:Number(values.get('remaining')), reason:values.get('reason') }, authHeaders());
                setMsg('Leave balance updated.'); setAdjust(null); await loadCore();
              } catch (error) { setError(error.response?.data?.message || 'Balance update failed'); }
              finally { setBusy(false); }
            }}>
              <Modal.Body>{error&&<Alert variant="danger">{error}</Alert>}<p>{adjust.name}</p>
                <Form.Label htmlFor="balance-type">Leave type</Form.Label>
                <Form.Select id="balance-type" name="leaveType">{['casual','sick','maternity'].filter(k => adjust[k] !== undefined).map(k => <option key={k} value={k}>{k} ({adjust[k]} days available)</option>)}</Form.Select>
                <Form.Label htmlFor="remaining-days" className="mt-3">New remaining days</Form.Label>
                <Form.Control id="remaining-days" type="number" name="remaining" min="0" step="0.5" required/>
                <Form.Label htmlFor="balance-reason" className="mt-3">Reason for adjustment</Form.Label>
                <Form.Control id="balance-reason" name="reason" maxLength={500} required/>
              </Modal.Body><Modal.Footer><Button type="submit" disabled={busy}>Save balance</Button></Modal.Footer>
            </Form></Modal>}

          {rejecting && <Modal centered show onHide={()=>{if (!busy) {setRejecting(null);setError('');}}} aria-labelledby="reject-leave">
            <Form onSubmit={rejectLeave}>
              <Modal.Header closeButton><Modal.Title id="reject-leave">Reject leave</Modal.Title></Modal.Header>
              <Modal.Body>
                <p>{rejecting.employeeId?.name} · {period(rejecting)}</p>
                {error && <Alert variant="danger">{error}</Alert>}
                <Form.Label htmlFor="rejection-note">Reason for rejection</Form.Label>
                <Form.Control as="textarea" rows={3} id="rejection-note" name="reason" required maxLength={1000} autoFocus/>
              </Modal.Body>
              <Modal.Footer>
                <Button variant="outline-secondary" disabled={busy} onClick={()=>{setRejecting(null);setError('');}}>Cancel</Button>
                <Button type="submit" variant="danger" disabled={busy}>Reject leave</Button>
              </Modal.Footer>
            </Form>
          </Modal>}

          {/* Apply Leave Modal */}
          <Modal show={showApply} onHide={()=>setShowApply(false)} centered className="leave-corp__modal">
            <Modal.Header closeButton><Modal.Title>Apply Leave</Modal.Title></Modal.Header>
            <Form onSubmit={submitApply}>
              <Modal.Body>
                {error&&<Alert variant="danger">{error}</Alert>}
                {!mine && (role === 'Admin' || role === 'HR') && (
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
                        {LEAVE_TYPES.filter(t => t.key !== 'maternity').map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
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
                      <Form.Control type="date" name="endDate" min={applyForm.startDate} disabled={!!applyForm.halfDaySession} value={applyForm.halfDaySession ? applyForm.startDate : applyForm.endDate} onChange={onChangeApply} required />
                    </Form.Group>
                  </Col>
                </Row>

                <Alert variant="info" className="mb-0">
                  Working days are counted automatically on the server, excluding your company’s weekly offs and configured holidays.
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
