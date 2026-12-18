import { apiBase } from '../api';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Container, Row, Col, Card, Button, Form, Alert, Badge, Modal, Table } from 'react-bootstrap';
import axios from 'axios';
import ProtectedRoute from '../components/ProtectedRoute';
import { AuthContext } from '../context/authContext';

const api = (p) => `${apiBase}${p}`;
const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });

const STAGES = ['Applied','Screening','Interview','Offer','Hired','Rejected'];
const ALL_MODULES = ['Attendance', 'LeaveManagement', 'Timesheets', 'Holidays', 'Payroll', 'Onboarding', 'PerformanceEmployee'];

export default function RecruitmentPipeline() {
  const { user } = useContext(AuthContext) || {};
  const isMover = ['HR','Admin','Manager'].includes(user?.role || '') || user?.duty === 'Recruiter';

  const [jobs, setJobs] = useState([]);
  const [jobId, setJobId] = useState('');
  const [jobsReady, setJobsReady] = useState(false);
  const latest = useRef(null);
  const [q, setQ] = useState('');
  const [data, setData] = useState([]);
  const [dragId, setDragId] = useState(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  // Detail modal
  const [show, setShow] = useState(false);
  const [detail, setDetail] = useState(null);
  const [interviewers, setInterviewers] = useState([]);
  const [iv, setIv] = useState({ when: '', type: '', interviewerId: '', feedback: '' });
  const [offers, setOffers] = useState([]);
  const [offer, setOffer] = useState({ title: '', salary: '', startDate: '', notes: '' });
  const [busy, setBusy] = useState(false);

  // Modules for hire
  const [hireModules, setHireModules] = useState([]);

  // Password modal after hire
  const [pwModal, setPwModal] = useState(false);
  const [pwInfo, setPwInfo] = useState({ name: '', email: '', password: '' });

  const toggleHireModule = (m) => {
    setHireModules(prev => {
      const s = new Set(prev);
      if (s.has(m)) s.delete(m); else s.add(m);
      return Array.from(s);
    });
  };

  const loadJobs = useCallback(async () => {
    try {
      const res = await axios.get(api('/api/jobs?status=Open'), authHeaders());
      const rows = Array.isArray(res.data) ? res.data : [];
      setJobs(rows);
      if (rows.length) setJobId(current => current || rows[0]._id);
    } catch { /* The all-jobs view still works. */ }
    finally { setJobsReady(true); }
  }, []);

  const load = useCallback(async () => {
    latest.current?.abort();
    const c = new AbortController();
    latest.current = c;
    setErr('');
    try {
      const params = [];
      if (jobId) params.push(`jobId=${encodeURIComponent(jobId)}`);
      if (q) params.push(`q=${encodeURIComponent(q)}`);
      const res = await axios.get(api(`/api/candidates${params.length ? `?${params.join('&')}` : ''}`), {...authHeaders(), signal:c.signal});
      if (c.signal.aborted) return;
      setData(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      if (!c.signal.aborted) setErr(e?.response?.data?.message || 'Failed to load candidates');
    }
  }, [jobId, q]);

  useEffect(() => { loadJobs(); }, [loadJobs]);
  useEffect(() => {
    if (!jobsReady) return;
    const timer = setTimeout(load, q ? 180 : 0);
    return () => {clearTimeout(timer);latest.current?.abort()};
  }, [load, jobsReady, q]);

  const byStage = useMemo(() => {
    const map = Object.fromEntries(STAGES.map(s=>[s, []]));
    (data || []).forEach(c => { (map[c.stage] || map.Applied).push(c); });
    return map;
  }, [data]);

  const openDetail = async (id) => {
    setErr(''); setMsg('');
    try {
      const [candRes, intRes, offRes] = await Promise.all([
        axios.get(api(`/api/candidates/${id}`), authHeaders()),
        axios.get(api('/api/candidates/interviewers'), authHeaders()),
        axios.get(api(`/api/offers?candidateId=${id}`), authHeaders()),
      ]);
      setDetail(candRes.data || null);
      setInterviewers(Array.isArray(intRes.data) ? intRes.data : []);
      setOffers(Array.isArray(offRes.data) ? offRes.data : []);
      setIv({ when: '', type: '', interviewerId: '', feedback: '' });
      setOffer({ title: '', salary: '', startDate: '', notes: '' });
      setHireModules(ALL_MODULES);
      setShow(true);
    } catch (e) {
      setErr(e?.response?.data?.message || 'Failed to load candidate');
    }
  };

  const onDropTo = async (stage) => {
    if (!dragId || !isMover) return;
    if (stage === 'Hired') { await openDetail(dragId); setDragId(null); return; }
    setMsg(''); setErr('');
    try {
      await axios.put(api(`/api/candidates/${dragId}/stage`), { stage }, authHeaders());
      setMsg(`Moved to ${stage}`);
      await load();
    } catch (e) {
      setErr(e?.response?.data?.message || 'Move failed');
    } finally {
      setDragId(null);
      setTimeout(()=>setMsg(''), 1200);
    }
  };

  const changeStage = async (stage) => {
    if (!detail?._id) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await axios.put(api(`/api/candidates/${detail._id}/stage`), { stage }, authHeaders());
      setMsg(`Stage updated to ${stage}`);
      await load();
      const res = await axios.get(api(`/api/candidates/${detail._id}`), authHeaders());
      setDetail(res.data || null);
    } catch (e) {
      setErr(e?.response?.data?.message || 'Update failed');
    } finally { setBusy(false); }
  };

  const assignToMe = async () => {
    if (!detail?._id) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await axios.put(api(`/api/candidates/${detail._id}/assign`), { assignedTo: user?._id }, authHeaders());
      setMsg('Assigned to you');
      await load();
      const res = await axios.get(api(`/api/candidates/${detail._id}`), authHeaders());
      setDetail(res.data || null);
    } catch (e) {
      setErr(e?.response?.data?.message || 'Assign failed');
    } finally { setBusy(false); }
  };

  const addInterview = async () => {
    if (!detail?._id) return;
    if (!iv.when) { setErr('Interview datetime is required'); return; }
    setBusy(true); setErr(''); setMsg('');
    try {
      await axios.post(api(`/api/candidates/${detail._id}/interviews`), iv, authHeaders());
      setMsg('Interview added');
      setIv({ when: '', type: '', interviewerId: '', feedback: '' });
      const res = await axios.get(api(`/api/candidates/${detail._id}`), authHeaders());
      setDetail(res.data || null);
    } catch (e) {
      setErr(e?.response?.data?.message || 'Add interview failed');
    } finally { setBusy(false); }
  };

  const deleteInterview = async (idx) => {
    if (!detail?._id) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await axios.delete(api(`/api/candidates/${detail._id}/interviews/${idx}`), authHeaders());
      setMsg('Interview removed');
      const res = await axios.get(api(`/api/candidates/${detail._id}`), authHeaders());
      setDetail(res.data || null);
    } catch (e) {
      setErr(e?.response?.data?.message || 'Delete failed');
    } finally { setBusy(false); }
  };

  const createOffer = async () => {
    if (!detail?._id) return;
    if (!offer.title.trim()) { setErr('Offer title is required'); return; }
    setBusy(true); setErr(''); setMsg('');
    try {
      await axios.post(api('/api/offers'), {
        candidateId: detail._id,
        title: offer.title,
        salary: offer.salary,
        startDate: offer.startDate || undefined,
        notes: offer.notes
      }, authHeaders());

      // Move to Offer stage automatically
      await axios.put(api(`/api/candidates/${detail._id}/stage`), { stage: 'Offer' }, authHeaders());

      const [candRes, offRes] = await Promise.all([
        axios.get(api(`/api/candidates/${detail._id}`), authHeaders()),
        axios.get(api(`/api/offers?candidateId=${detail._id}`), authHeaders()),
      ]);
      setDetail(candRes.data || null);
      setOffers(Array.isArray(offRes.data) ? offRes.data : []);
      setOffer({ title: '', salary: '', startDate: '', notes: '' });
      setMsg('Offer created');
      await load();
    } catch (e) {
      setErr(e?.response?.data?.message || 'Create offer failed');
    } finally { setBusy(false); }
  };

  // Mark Hired -> create User + Employee via onboarding/hire, with selected modules
  const markHired = async () => {
    if (!detail?._id) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      const hirePayload = {
        candidateId: detail._id,
        name: detail.name,
        email: detail.email,
        phone: detail.phone || '',
        designation: detail.jobId?.title || 'Employee',
        department: detail.jobId?.department?.name || 'General',
        location: detail.location || '',
        startDate: offer.startDate || undefined,
        modules: hireModules, // ⬅️ NEW
      };
      const hireRes = await axios.post(api('/api/onboarding/hire'), hirePayload, authHeaders());

      setMsg('Employee login and onboarding checklist are ready.');
      await load();

      if (hireRes?.data?.temporaryPassword) {
        setPwInfo({
          name: hireRes?.data?.employee?.name || detail.name,
          email: hireRes?.data?.employee?.email || detail.email,
          password: hireRes.data.temporaryPassword,
        });
        setPwModal(true);
      }

      const candRes = await axios.get(api(`/api/candidates/${detail._id}`), authHeaders());
      setDetail(candRes.data || null);
    } catch (e) {
      setErr(e?.response?.data?.message || 'Hired update failed');
    } finally { setBusy(false); }
  };

  return (
    <ProtectedRoute duties={['Recruiter']} roles={['HR','Admin','Manager']} modules={['Recruitment']}>
      <Container className="mt-4">
        <h2>Recruitment Pipeline</h2>
        {err && <Alert variant="danger">{err}</Alert>}
        {msg && <Alert variant="success">{msg}</Alert>}

        <Card className="mb-3">
          <Card.Body className="d-flex gap-2">
            <Form.Select value={jobId} onChange={(e)=>setJobId(e.target.value)} style={{ maxWidth: 280 }}>
              <option value="">All Jobs</option>
              {jobs.map(j => <option key={j._id} value={j._id}>{j.title}</option>)}
            </Form.Select>
            <Form.Control placeholder="Search name/email/phone/tag" value={q} onChange={(e)=>setQ(e.target.value)} />
            <Button variant="outline-secondary" onClick={()=>setQ('')}>Clear</Button>
          </Card.Body>
        </Card>

        <Row xs={1} md={3} lg={6} className="g-3">
          {STAGES.map(stage => (
            <Col key={stage}>
              <Card
                onDragOver={(e)=>e.preventDefault()}
                onDrop={()=>onDropTo(stage)}
                style={{ minHeight: 300 }}
              >
                <Card.Header className="d-flex justify-content-between align-items-center">
                  <span>{stage}</span>
                  <Badge bg="secondary">{byStage[stage]?.length || 0}</Badge>
                </Card.Header>
                <Card.Body>
                  {(byStage[stage] || []).map(c => (
                    <Card
                      key={c._id}
                      className="mb-2"
                      draggable={isMover}
                      onDragStart={()=>setDragId(c._id)}
                      onClick={()=>openDetail(c._id)}
                    >
                      <Card.Body className="p-2">
                        <div className="fw-bold">{c.name}</div>
                        <div className="small text-muted">{c.email || '—'} {c.phone ? `• ${c.phone}` : ''}</div>
                        {c.jobId?.title && <div className="small">{c.jobId.title}</div>}
                        {c.tags?.length ? <div className="small">Tags: {c.tags.join(', ')}</div> : null}
                      </Card.Body>
                    </Card>
                  ))}
                  {(!byStage[stage] || byStage[stage].length === 0) && (
                    <div className="text-muted small">No candidates</div>
                  )}
                </Card.Body>
              </Card>
            </Col>
          ))}
        </Row>

        {/* -------- Candidate Detail Modal -------- */}
        <Modal scrollable show={show} onHide={()=>setShow(false)} size="lg" centered>
          <Modal.Header closeButton>
            <Modal.Title>Candidate Details</Modal.Title>
          </Modal.Header>
          <Modal.Body>
            {detail ? (
              <>
                <div className="mb-3">
                  <div className="d-flex justify-content-between">
                    <div>
                      <div className="h5 mb-0">{detail.name}</div>
                      <div className="text-muted small">
                        {detail.email || '—'} {detail.phone ? `• ${detail.phone}` : ''} {detail.jobId?.title ? `• ${detail.jobId.title}` : ''}
                      </div>
                    </div>
                    <div className="d-flex gap-2">
                      <Form.Select
                        size="sm"
                        value={detail.stage}
                        onChange={(e)=>changeStage(e.target.value)}
                        disabled={busy || detail.stage === 'Hired'}
                      >
                        {STAGES.map(s => <option disabled={s === 'Hired'} key={s} value={s}>{s}</option>)}
                      </Form.Select>
                      <Button size="sm" variant="outline-primary" onClick={assignToMe} disabled={busy}>
                        Assign to me
                      </Button>
                    </div>
                  </div>
                  {detail.assignedTo?.name && <div className="small mt-1">Assigned to: {detail.assignedTo.name}</div>}
                  {detail.notes && <div className="small mt-2"><strong>Notes:</strong> {detail.notes}</div>}
                  {detail.resumeUrl && (
                    <div className="small mt-1">
                      <a href={detail.resumeUrl} target="_blank" rel="noreferrer">View Resume</a>
                    </div>
                  )}
                </div>

                {/* Modules selection for Hire */}
                <Card className="mb-3">
                  <Card.Header>Access Modules for New Hire</Card.Header>
                  <Card.Body>
                    <div className="d-flex flex-wrap gap-3">
                      {ALL_MODULES.map(m => (
                        <Form.Check
                          key={m}
                          type="checkbox"
                          id={`hire-mod-${m}`}
                          label={m}
                          checked={hireModules.includes(m)}
                          onChange={() => toggleHireModule(m)}
                        />
                      ))}
                    </div>
                    <small className="text-muted">Selected modules will be assigned to the employee’s login when marked as Hired.</small>
                  </Card.Body>
                </Card>

                {/* (rest: Interviews / Offers UI unchanged) */}
                <Card className="mb-3">
                  <Card.Header>Interviews</Card.Header>
                  <Card.Body>
                    <Table bordered responsive size="sm">
                      <thead>
                        <tr>
                          <th>When</th>
                          <th>Type</th>
                          <th>Interviewer</th>
                          <th>Feedback</th>
                          <th style={{ width: 100 }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.interviews?.length ? detail.interviews.map((ivw, i) => (
                          <tr key={i}>
                            <td>{ivw.when ? new Date(ivw.when).toLocaleString() : '—'}</td>
                            <td>{ivw.type || '—'}</td>
                            <td>{ivw.interviewerId?.name || '—'}</td>
                            <td>{ivw.feedback || '—'}</td>
                            <td>
                              <Button size="sm" variant="danger" onClick={()=>deleteInterview(i)} disabled={busy}>Delete</Button>
                            </td>
                          </tr>
                        )) : (
                          <tr><td colSpan="5">No interviews</td></tr>
                        )}
                      </tbody>
                    </Table>

                    <div className="mt-3">
                      <div className="fw-bold mb-2">Schedule Interview</div>
                      <Row className="g-2">
                        <Col md={4}>
                          <Form.Control
                            type="datetime-local"
                            value={iv.when}
                            onChange={(e)=>setIv({...iv, when: e.target.value})}
                          />
                        </Col>
                        <Col md={3}>
                          <Form.Select value={iv.type} onChange={(e)=>setIv({...iv, type: e.target.value})}>
                            <option value="">Type</option>
                            <option value="Phone">Phone</option>
                            <option value="Video">Video</option>
                            <option value="Onsite">Onsite</option>
                          </Form.Select>
                        </Col>
                        <Col md={3}>
                          <Form.Select
                            value={iv.interviewerId}
                            onChange={(e)=>setIv({...iv, interviewerId: e.target.value})}
                          >
                            <option value="">Select Interviewer</option>
                            {interviewers.map(u => (
                              <option key={u._id} value={u._id}>{u.name} ({u.role})</option>
                            ))}
                          </Form.Select>
                        </Col>
                        <Col md={2}>
                          <Form.Control
                            placeholder="Feedback (opt)"
                            value={iv.feedback}
                            onChange={(e)=>setIv({...iv, feedback: e.target.value})}
                          />
                        </Col>
                      </Row>
                      <div className="mt-2">
                        <Button onClick={addInterview} disabled={busy || !iv.when}>Add Interview</Button>
                      </div>
                    </div>
                  </Card.Body>
                </Card>

                {offers?.length ? (
                  <Card className="mt-3">
                    <Card.Header>Offers</Card.Header>
                    <Card.Body>
                      {offers.map(o => (
                        <div key={o._id} className="mb-2">
                          <div className="fw-bold">{o.title}</div>
                          <div className="small text-muted">
                            {o.salary || '—'} {o.startDate ? `• Start: ${new Date(o.startDate).toLocaleDateString()}` : ''} • {o.status}
                          </div>
                          {o.notes && <div className="small">{o.notes}</div>}
                        </div>
                      ))}
                    </Card.Body>
                  </Card>
                ) : null}

                {(['HR','Admin'].includes(user?.role) || user?.duty === 'Recruiter') && (
                  <Card className="mt-3">
                    <Card.Header>Create Offer</Card.Header>
                    <Card.Body>
                      <Row className="g-2">
                        <Col md={4}>
                          <Form.Control placeholder="Title *" value={offer.title} onChange={(e)=>setOffer({...offer, title: e.target.value})} />
                        </Col>
                        <Col md={3}>
                          <Form.Control placeholder="Salary" value={offer.salary} onChange={(e)=>setOffer({...offer, salary: e.target.value})} />
                        </Col>
                        <Col md={3}>
                          <Form.Control type="date" value={offer.startDate} onChange={(e)=>setOffer({...offer, startDate: e.target.value})} />
                        </Col>
                        <Col md={12}>
                          <Form.Control as="textarea" rows={2} placeholder="Notes" value={offer.notes} onChange={(e)=>setOffer({...offer, notes: e.target.value})} />
                        </Col>
                      </Row>
                    </Card.Body>
                  </Card>
                )}
              </>
            ) : (
              <div>Loading…</div>
            )}
          </Modal.Body>
          <Modal.Footer>
            {detail && (['HR','Admin'].includes(user?.role) || user?.duty==='Recruiter') && <>
              <Button onClick={createOffer} disabled={busy||detail.hireCompleted}>Save Offer</Button>
              <Button variant="success" onClick={markHired} disabled={busy || detail.hireCompleted}>Mark Hired</Button>
            </>}
            <Button variant="secondary" onClick={()=>setShow(false)}>Close</Button>
          </Modal.Footer>
        </Modal>

        {/* Temporary Password Modal after Hire */}
        <Modal show={pwModal} onHide={()=>setPwModal(false)} centered>
          <Modal.Header closeButton><Modal.Title>New hire initial password</Modal.Title></Modal.Header>
          <Modal.Body>
            <Alert variant="warning">Share the initial password privately. The new hire signs in with their work email and changes it on first login, within seven days.</Alert>
            <div className="mb-2"><strong>Name:</strong> {pwInfo.name || '-'}</div>
            <div className="mb-2"><strong>Email:</strong> {pwInfo.email || '-'}</div>
            <div className="mb-2"><strong>Initial password:</strong> <code style={{ userSelect: 'all' }}>{pwInfo.password || '-'}</code></div>
          </Modal.Body>
          <Modal.Footer>
            <Button variant="primary" onClick={()=>setPwModal(false)}>Done</Button>
          </Modal.Footer>
        </Modal>
      </Container>
    </ProtectedRoute>
  );
}
