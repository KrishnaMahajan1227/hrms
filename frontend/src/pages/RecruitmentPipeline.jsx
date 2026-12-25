import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Container, Row, Col, Button, Form, Alert, Modal, Badge } from 'react-bootstrap';
import axios from 'axios';
import { apiBase } from '../api';
import { downloadFile } from '../downloadFile';
import ProtectedRoute from '../components/ProtectedRoute';
import { AuthContext } from '../context/authContext';
import '../styles/hiring.css';

const api = (p) => `${apiBase}${p}`;
const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });
const STAGES = ['Applied', 'Screening', 'Interview', 'Offer', 'Hired', 'Rejected'];
const NEXT = { Applied: 'Screening', Screening: 'Interview', Interview: 'Offer', Rejected: 'Screening' };
const MODULES = { Attendance: 'Attendance', LeaveManagement: 'Leave', Timesheets: 'Timesheets', Holidays: 'Holidays',
  Payroll: 'Payslips', Onboarding: 'Onboarding', PerformanceEmployee: 'Performance' };
const noInterview = { when: '', type: 'Video', interviewerId: '', feedback: '' };
const noOffer = { title: '', salary: '', startDate: '', notes: '' };
const noPerson = { name: '', email: '', phone: '', jobId: '' };
const day = (value) => (value ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const reason = (e, fallback) => e?.response?.data?.message || e?.response?.data?.errors?.[0]?.msg || fallback;

export default function RecruitmentPipeline() {
  const { user } = useContext(AuthContext) || {};
  const canManage = ['HR', 'Admin'].includes(user?.role) || user?.duty === 'Recruiter';
  const canMove = canManage || user?.role === 'Manager';
  const [params, setParams] = useSearchParams();
  const jobId = params.get('jobId') || '';
  const wanted = params.get('candidate') || '';

  const [jobs, setJobs] = useState([]);
  const [q, setQ] = useState('');
  const [people, setPeople] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const latest = useRef(null);

  const [detail, setDetail] = useState(null);
  const [offers, setOffers] = useState([]);
  const [interviewers, setInterviewers] = useState([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState({ type: '', text: '' });
  const [screen, setScreen] = useState({ rating: 0, notes: '' });
  const [interview, setInterview] = useState(noInterview);
  const [offer, setOffer] = useState(noOffer);
  const [hire, setHire] = useState(null);
  const [adding, setAdding] = useState(null);
  const [access, setAccess] = useState(null);

  const load = useCallback(async () => {
    latest.current?.abort();
    const c = new AbortController();
    latest.current = c;
    try {
      const res = await axios.get(api('/api/candidates'), { ...authHeaders(), params: { ...(jobId && { jobId }), ...(q && { q }) }, signal: c.signal });
      setPeople(Array.isArray(res.data) ? res.data : []);
      setErr('');
    } catch (e) {
      if (!c.signal.aborted) setErr(reason(e, 'Failed to load candidates'));
    }
  }, [jobId, q]);

  useEffect(() => {
    axios.get(api('/api/jobs'), authHeaders()).then((res) => setJobs(Array.isArray(res.data) ? res.data : [])).catch(() => {});
  }, []);
  useEffect(() => {
    const timer = setTimeout(load, q ? 200 : 0);
    return () => { clearTimeout(timer); latest.current?.abort(); };
  }, [load, q]);

  const fetchDetail = useCallback(async (id) => {
    const [person, offerRows] = await Promise.all([
      axios.get(api(`/api/candidates/${id}`), authHeaders()),
      axios.get(api(`/api/offers?candidateId=${id}`), authHeaders()),
    ]);
    setDetail(person.data);
    setOffers(Array.isArray(offerRows.data) ? offerRows.data : []);
    return person.data;
  }, []);

  const openDetail = useCallback(async (id) => {
    setNote({ type: '', text: '' }); setHire(null); setInterview(noInterview); setOffer(noOffer);
    try {
      const person = await fetchDetail(id);
      setScreen({ rating: person.rating || 0, notes: person.notes || '' });
      const res = await axios.get(api('/api/candidates/interviewers'), authHeaders());
      setInterviewers(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      setErr(reason(e, 'Failed to load candidate'));
    }
  }, [fetchDetail]);

  // Opened from a notification.
  useEffect(() => { if (wanted) openDetail(wanted); }, [wanted, openDetail]);

  const close = () => {
    setDetail(null);
    if (wanted) { const next = new URLSearchParams(params); next.delete('candidate'); setParams(next, { replace: true }); }
  };

  const act = async (work, done) => {
    setBusy(true); setNote({ type: '', text: '' });
    try {
      await work();
      await Promise.all([fetchDetail(detail._id), load()]);
      setNote({ type: 'success', text: done });
      return true;
    } catch (e) {
      setNote({ type: 'danger', text: reason(e, 'That did not work') });
      return false;
    } finally { setBusy(false); }
  };

  const url = (tail = '') => api(`/api/candidates/${detail._id}${tail}`);
  const move = (stage) => act(() => axios.put(url('/stage'), { stage }, authHeaders()), `Moved to ${stage}`);

  const drop = async (stage) => {
    const id = dragId;
    setDragId(null);
    if (!id || !canMove) return;
    if (stage === 'Hired') return openDetail(id);
    try { await axios.put(api(`/api/candidates/${id}/stage`), { stage }, authHeaders()); await load(); }
    catch (e) { setErr(reason(e, 'Move failed')); }
  };

  const addInterview = () => act(async () => {
    await axios.post(url('/interviews'), { ...interview, when: new Date(interview.when).toISOString() }, authHeaders());
    if (['Applied', 'Screening'].includes(detail.stage)) await axios.put(url('/stage'), { stage: 'Interview' }, authHeaders());
    setInterview(noInterview);
  }, 'Interview scheduled');

  const addOffer = () => act(async () => {
    await axios.post(api('/api/offers'), { ...offer, candidateId: detail._id, startDate: offer.startDate || undefined }, authHeaders());
    await axios.put(url('/stage'), { stage: 'Offer' }, authHeaders());
    setOffer(noOffer);
  }, 'Offer saved');

  const startHire = () => {
    const accepted = offers.find((o) => o.status === 'Accepted');
    setHire({ designation: accepted?.title || detail.jobId?.title || '', department: '', location: '',
      startDate: accepted?.startDate?.slice(0, 10) || '', modules: Object.keys(MODULES) });
  };

  const confirmHire = async (event) => {
    event.preventDefault();
    let result;
    const ok = await act(async () => {
      const res = await axios.post(api('/api/onboarding/hire'), { candidateId: detail._id, name: detail.name, email: detail.email,
        phone: detail.phone || '', designation: hire.designation, department: hire.department || 'General',
        location: hire.location || 'HQ', startDate: hire.startDate || undefined, modules: hire.modules }, authHeaders());
      result = res.data;
    }, 'Hired. The onboarding checklist is ready.');
    if (!ok) return;
    setHire(null);
    if (result?.temporaryPassword) setAccess({ name: detail.name, email: detail.email, password: result.temporaryPassword });
  };

  const addPerson = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await axios.post(api('/api/candidates'), { ...adding, jobId: adding.jobId || undefined, source: 'Added by HR' }, authHeaders());
      setAdding(null); setMsg('Candidate added'); await load();
    } catch (e) {
      setAdding({ ...adding, error: reason(e, 'Could not add the candidate') });
    } finally { setBusy(false); }
  };

  const byStage = useMemo(() => {
    const map = Object.fromEntries(STAGES.map((s) => [s, []]));
    (people || []).forEach((c) => (map[c.stage] || map.Applied).push(c));
    return map;
  }, [people]);

  const locked = detail?.stage === 'Hired';
  const input = (state, set, key, label, props = {}) => (
    <Form.Group className="mb-2" controlId={`f-${key}`}>
      <Form.Label>{label}</Form.Label>
      <Form.Control value={state[key]} onChange={(e) => set({ ...state, [key]: e.target.value })} {...props} />
    </Form.Group>
  );

  return (
    <ProtectedRoute duties={['Recruiter']} roles={['HR', 'Admin', 'Manager']} modules={['Recruitment']}>
      <Container fluid className="mt-4">
        <div className="hire-head">
          <div>
            <h1>Recruitment</h1>
            <p>Website applications land in “Applied”. Open a card to screen, interview, offer and hire.</p>
          </div>
          <div className="hire-actions">
            <Button variant="outline-secondary" onClick={load}>Refresh</Button>
            {canManage && <Button onClick={() => setAdding(noPerson)}>Add candidate</Button>}
          </div>
        </div>
        {err && <Alert variant="danger" dismissible onClose={() => setErr('')}>{err}</Alert>}
        {msg && <Alert variant="success" dismissible onClose={() => setMsg('')}>{msg}</Alert>}

        <div className="hire-card hire-actions">
          <Form.Select aria-label="Filter by job" value={jobId} onChange={(e) => setParams(e.target.value ? { jobId: e.target.value } : {})} style={{ maxWidth: 300 }}>
            <option value="">All jobs</option>
            {jobs.map((j) => <option key={j._id} value={j._id}>{j.title}{j.status !== 'Open' ? ` (${j.status})` : ''}</option>)}
          </Form.Select>
          <Form.Control type="search" aria-label="Search candidates" placeholder="Search name, email or phone" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 360 }} />
        </div>

        <div className="hire-board">
          {STAGES.map((stage) => (
            <section className="hire-column" key={stage} onDragOver={(e) => e.preventDefault()} onDrop={() => drop(stage)}>
              <h2><span>{stage}</span><Badge bg="secondary">{byStage[stage].length}</Badge></h2>
              {byStage[stage].map((c) => (
                <button type="button" className="hire-person" key={c._id} draggable={canMove} onDragStart={() => setDragId(c._id)} onClick={() => openDetail(c._id)}>
                  <strong>{c.name}</strong>
                  <span>{c.jobId?.title || 'General application'}</span>
                  <span className="d-block hire-muted">{day(c.createdAt)}{c.rating ? ` · ${'★'.repeat(c.rating)}` : ''}</span>
                </button>
              ))}
              {people && !byStage[stage].length && <p className="hire-muted">No candidates</p>}
            </section>
          ))}
        </div>

        <Modal scrollable show={Boolean(detail)} onHide={close} size="lg" centered>
          {detail && <>
            <Modal.Header closeButton>
              <Modal.Title>{detail.name} <Badge bg={detail.stage === 'Rejected' ? 'danger' : locked ? 'success' : 'secondary'}>{detail.stage}</Badge></Modal.Title>
            </Modal.Header>
            <Modal.Body>
              {note.text && <Alert variant={note.type}>{note.text}</Alert>}
              <p className="mb-1">{[detail.email, detail.phone].filter(Boolean).join(' · ') || 'No contact details'}</p>
              <p className="hire-muted">{detail.jobId?.title || 'General application'} · {detail.source || 'Manual'} · {day(detail.createdAt)}</p>
              <div className="hire-actions mt-2">
                {detail.resumeName && <Button size="sm" variant="outline-primary" onClick={() => downloadFile(url('/resume'), detail.resumeName).catch(() => setNote({ type: 'danger', text: 'Could not download the resume' }))}>Download resume</Button>}
                {detail.resumeUrl && <a className="btn btn-sm btn-outline-primary" href={detail.resumeUrl} target="_blank" rel="noreferrer">Open resume link</a>}
                {!detail.resumeName && !detail.resumeUrl && <span className="hire-muted">No resume attached</span>}
                {canMove && !locked && NEXT[detail.stage] && <Button size="sm" disabled={busy} onClick={() => move(NEXT[detail.stage])}>Move to {NEXT[detail.stage]}</Button>}
                {canMove && !locked && detail.stage !== 'Rejected' && <Button size="sm" variant="outline-danger" disabled={busy} onClick={() => move('Rejected')}>Reject</Button>}
              </div>

              {detail.coverNote && <div className="hire-section">
                <h3>Applicant’s message</h3>
                <p style={{ whiteSpace: 'pre-line' }}>{detail.coverNote}</p>
              </div>}

              <div className="hire-section">
                <h3>Screening</h3>
                <div className="hire-stars" role="group" aria-label="Rating">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button type="button" key={n} disabled={!canManage} className={n <= screen.rating ? 'on' : ''} aria-label={`${n} of 5`} aria-pressed={screen.rating === n}
                      onClick={() => setScreen({ ...screen, rating: screen.rating === n ? 0 : n })}>★</button>
                  ))}
                </div>
                <Form.Control as="textarea" rows={3} aria-label="Screening notes" placeholder="Skills, notice period, expected salary, remarks"
                  value={screen.notes} readOnly={!canManage} onChange={(e) => setScreen({ ...screen, notes: e.target.value })} />
                {canManage && <Button size="sm" className="mt-2" disabled={busy} onClick={() => act(() => axios.put(url(), screen, authHeaders()), 'Screening saved')}>Save screening</Button>}
              </div>

              <div className="hire-section">
                <h3>Interviews</h3>
                {!detail.interviews?.length && <p className="hire-muted">None scheduled</p>}
                {detail.interviews?.map((item, i) => (
                  <div className="hire-row mb-2" key={`${item.when}-${i}`}>
                    <div><strong>{item.when ? new Date(item.when).toLocaleString() : 'No time'}</strong> · {item.type || 'Interview'} · {item.interviewerId?.name || 'Interviewer not set'}
                      {item.feedback && <div className="hire-muted">{item.feedback}</div>}</div>
                    {canMove && <div className="hire-actions">
                      <Button size="sm" variant="outline-secondary" disabled={busy} onClick={() => {
                        const feedback = window.prompt('Interview feedback', item.feedback || '');
                        if (feedback !== null) act(() => axios.put(url(`/interviews/${i}`), { feedback }, authHeaders()), 'Feedback saved');
                      }}>Feedback</Button>
                      <Button size="sm" variant="outline-danger" disabled={busy} onClick={() => act(() => axios.delete(url(`/interviews/${i}`), authHeaders()), 'Interview removed')}>Remove</Button>
                    </div>}
                  </div>
                ))}
                {canMove && !locked && <Row className="g-2 align-items-end">
                  <Col md={4}>{input(interview, setInterview, 'when', 'Date and time', { type: 'datetime-local' })}</Col>
                  <Col md={3}><Form.Group className="mb-2"><Form.Label>Mode</Form.Label>
                    <Form.Select aria-label="Mode" value={interview.type} onChange={(e) => setInterview({ ...interview, type: e.target.value })}>
                      {['Video', 'Phone', 'Onsite'].map((t) => <option key={t}>{t}</option>)}
                    </Form.Select></Form.Group></Col>
                  <Col md={3}><Form.Group className="mb-2"><Form.Label>Interviewer</Form.Label>
                    <Form.Select aria-label="Interviewer" value={interview.interviewerId} onChange={(e) => setInterview({ ...interview, interviewerId: e.target.value })}>
                      <option value="">Not decided</option>
                      {interviewers.map((u) => <option key={u._id} value={u._id}>{u.name}</option>)}
                    </Form.Select></Form.Group></Col>
                  <Col md={2}><Button className="mb-2 w-100" disabled={busy || !interview.when} onClick={addInterview}>Schedule</Button></Col>
                </Row>}
              </div>

              <div className="hire-section">
                <h3>Offer</h3>
                {!offers.length && <p className="hire-muted">No offer yet</p>}
                {offers.map((o) => (
                  <div className="hire-row mb-2" key={o._id}>
                    <div><strong>{o.title}</strong> · {o.salary || 'Salary not set'}{o.startDate && ` · Joins ${day(o.startDate)}`}
                      {o.notes && <div className="hire-muted">{o.notes}</div>}</div>
                    <Form.Select size="sm" style={{ width: 140 }} aria-label="Offer status" value={o.status} disabled={!canManage || busy || locked}
                      onChange={(e) => act(() => axios.put(api(`/api/offers/${o._id}/status`), { status: e.target.value }, authHeaders()), 'Offer updated')}>
                      {['Draft', 'Sent', 'Accepted', 'Declined'].map((s) => <option key={s}>{s}</option>)}
                    </Form.Select>
                  </div>
                ))}
                {canManage && !locked && <Row className="g-2 align-items-end">
                  <Col md={4}>{input(offer, setOffer, 'title', 'Role offered')}</Col>
                  <Col md={3}>{input(offer, setOffer, 'salary', 'Salary', { placeholder: '₹6 LPA' })}</Col>
                  <Col md={3}>{input(offer, setOffer, 'startDate', 'Joining date', { type: 'date' })}</Col>
                  <Col md={2}><Button className="mb-2 w-100" variant="outline-primary" disabled={busy || !offer.title.trim()} onClick={addOffer}>Save offer</Button></Col>
                </Row>}
              </div>

              {hire && !locked && (
                <Form className="hire-section" onSubmit={confirmHire}>
                  <h3>Hire and start onboarding</h3>
                  {!detail.email && <Alert variant="warning">This candidate has no email, which is needed to create a login.</Alert>}
                  <Row className="g-2">
                    <Col md={6}>{input(hire, setHire, 'designation', 'Designation *', { required: true })}</Col>
                    <Col md={6}>{input(hire, setHire, 'department', 'Department', { placeholder: 'General' })}</Col>
                    <Col md={6}>{input(hire, setHire, 'location', 'Work location', { placeholder: 'HQ' })}</Col>
                    <Col md={6}>{input(hire, setHire, 'startDate', 'Joining date', { type: 'date' })}</Col>
                  </Row>
                  <Form.Label>Access for the new employee</Form.Label>
                  <div className="d-flex flex-wrap gap-3 mb-3">
                    {Object.entries(MODULES).map(([key, label]) => (
                      <Form.Check key={key} id={`hire-${key}`} type="checkbox" label={label} checked={hire.modules.includes(key)}
                        onChange={() => setHire({ ...hire, modules: hire.modules.includes(key) ? hire.modules.filter((m) => m !== key) : [...hire.modules, key] })} />
                    ))}
                  </div>
                  <div className="hire-actions">
                    <Button type="submit" variant="success" disabled={busy || !detail.email}>Confirm hire</Button>
                    <Button variant="outline-secondary" onClick={() => setHire(null)}>Cancel</Button>
                  </div>
                </Form>
              )}
            </Modal.Body>
            <Modal.Footer>
              {canMove && <Button variant="outline-secondary" disabled={busy} onClick={() => act(() => axios.put(url('/assign'), { assignedTo: user?._id }, authHeaders()), 'Assigned to you')}>
                {detail.assignedTo?.name ? `Assigned: ${detail.assignedTo.name}` : 'Assign to me'}</Button>}
              {canManage && !detail.hireCompleted && !hire && detail.stage !== 'Rejected' && <Button variant="success" onClick={startHire}>Hire…</Button>}
              <Button variant="secondary" onClick={close}>Close</Button>
            </Modal.Footer>
          </>}
        </Modal>

        <Modal show={Boolean(adding)} onHide={() => setAdding(null)} centered>
          {adding && <Form onSubmit={addPerson}>
            <Modal.Header closeButton><Modal.Title>Add candidate</Modal.Title></Modal.Header>
            <Modal.Body>
              {adding.error && <Alert variant="danger">{adding.error}</Alert>}
              {input(adding, setAdding, 'name', 'Full name *', { required: true })}
              {input(adding, setAdding, 'email', 'Email', { type: 'email' })}
              {input(adding, setAdding, 'phone', 'Phone')}
              <Form.Group controlId="f-job"><Form.Label>Position</Form.Label>
                <Form.Select value={adding.jobId} onChange={(e) => setAdding({ ...adding, jobId: e.target.value })}>
                  <option value="">General</option>
                  {jobs.map((j) => <option key={j._id} value={j._id}>{j.title}</option>)}
                </Form.Select></Form.Group>
            </Modal.Body>
            <Modal.Footer><Button type="submit" disabled={busy}>Add</Button></Modal.Footer>
          </Form>}
        </Modal>

        <Modal show={Boolean(access)} onHide={() => setAccess(null)} centered>
          <Modal.Header closeButton><Modal.Title>New hire’s first password</Modal.Title></Modal.Header>
          <Modal.Body>
            <Alert variant="warning">Shown only once. Share it privately. They sign in with their work email and change it within seven days.</Alert>
            <p><strong>{access?.name}</strong><br />{access?.email}</p>
            <p>Password: <code style={{ userSelect: 'all' }}>{access?.password}</code></p>
          </Modal.Body>
          <Modal.Footer><Button onClick={() => setAccess(null)}>Done</Button></Modal.Footer>
        </Modal>
      </Container>
    </ProtectedRoute>
  );
}
