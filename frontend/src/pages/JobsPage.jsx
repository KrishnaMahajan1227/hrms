import { useCallback, useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Container, Button, Modal, Form, Alert, Badge, Row, Col } from 'react-bootstrap';
import axios from 'axios';
import { apiBase } from '../api';
import ProtectedRoute from '../components/ProtectedRoute';
import { AuthContext } from '../context/authContext';
import '../styles/hiring.css';

const api = (p) => `${apiBase}${p}`;
const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });
const emptyJob = { _id: null, title: '', code: '', team: '', workLocation: '', experience: '', description: '',
  requirements: '', employmentType: 'Full-Time', status: 'Draft' };
const tone = { Draft: 'secondary', Open: 'success', Closed: 'dark' };

function embedCode(company) {
  const api = apiBase ? ` data-api="${new URL(apiBase, window.location.origin).origin}"` : '';
  return `<div id="hr-careers"></div>\n<script src="${window.location.origin}/careers-widget.js" data-company="${company}"${api} async></script>`;
}

export default function JobsPage() {
  const { user } = useContext(AuthContext) || {};
  const canEdit = ['HR', 'Admin'].includes(user?.role) || user?.duty === 'Recruiter';
  const [rows, setRows] = useState(null);
  const [filter, setFilter] = useState('');
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [formErr, setFormErr] = useState('');
  const [msg, setMsg] = useState('');
  const [showCode, setShowCode] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await axios.get(api('/api/jobs'), authHeaders());
      setRows(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      setErr(e?.response?.data?.message || 'Failed to load jobs');
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = async (key, work, done) => {
    setBusy(key); setErr(''); setMsg('');
    try { await work(); setMsg(done); await load(); }
    catch (e) { setErr(e?.response?.data?.message || 'That did not work'); }
    finally { setBusy(''); }
  };
  const setStatus = (job, status) => act(job._id,
    () => axios.put(api(`/api/jobs/${job._id}/status`), { status }, authHeaders()),
    status === 'Open' ? `"${job.title}" is now live on your careers page` : `"${job.title}" is closed and hidden from the careers page`);
  const remove = (job) => window.confirm(`Delete "${job.title}"?`)
    && act(job._id, () => axios.delete(api(`/api/jobs/${job._id}`), authHeaders()), 'Job deleted');

  const save = async (event) => {
    event.preventDefault();
    setBusy('save'); setFormErr('');
    try {
      const { _id, title, code, team, workLocation, experience, description, requirements, employmentType, status } = form;
      const body = { title, code, team, workLocation, experience, description, requirements, employmentType, status };
      await axios[_id ? 'put' : 'post'](api(_id ? `/api/jobs/${_id}` : '/api/jobs'), body, authHeaders());
      setForm(null); setMsg('Job saved'); await load();
    } catch (e) {
      setFormErr(e?.response?.data?.message || e?.response?.data?.errors?.[0]?.msg || 'Save failed');
    } finally { setBusy(''); }
  };

  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); setMsg('Copied'); }
    catch { setErr('Select the text and copy it manually'); }
  };

  const open = (rows || []).filter((job) => job.status === 'Open').length;
  const shown = (rows || []).filter((job) => !filter || job.status === filter);
  const company = user?.tenantId || '';
  const careersUrl = `${window.location.origin}/apply?company=${encodeURIComponent(company)}`;
  const field = (key, label, props) => (
    <Form.Group className="mb-3" controlId={`job-${key}`}>
      <Form.Label>{label}</Form.Label>
      <Form.Control value={form[key] || ''} onChange={(e) => setForm({ ...form, [key]: e.target.value })} {...props} />
    </Form.Group>
  );

  return (
    <ProtectedRoute duties={['Recruiter']} roles={['HR', 'Admin', 'Manager']} modules={['Recruitment']}>
      <Container className="mt-4">
        <div className="hire-head">
          <div>
            <h1>Job openings</h1>
            <p>{open} live on your careers page. Publish or close a job and every connected website updates.</p>
          </div>
          <div className="hire-actions">
            <Button variant="outline-secondary" onClick={() => setShowCode(!showCode)} aria-expanded={showCode}>Add to your website</Button>
            {canEdit && <Button onClick={() => { setFormErr(''); setForm(emptyJob); }}>New job</Button>}
          </div>
        </div>
        {err && <Alert variant="danger" dismissible onClose={() => setErr('')}>{err}</Alert>}
        {msg && <Alert variant="success" dismissible onClose={() => setMsg('')}>{msg}</Alert>}

        {showCode && (
          <div className="hire-card">
            <h2>Show your openings on your own website</h2>
            <p className="hire-muted">Paste this where the job list should appear. Applications arrive in Recruitment automatically.</p>
            <pre className="hire-code">{embedCode(company)}</pre>
            <div className="hire-actions">
              <Button size="sm" onClick={() => copy(embedCode(company))}>Copy code</Button>
              <Button size="sm" variant="outline-secondary" onClick={() => copy(careersUrl)}>Copy careers page link</Button>
              <a className="btn btn-sm btn-outline-secondary" href={careersUrl} target="_blank" rel="noreferrer">Preview</a>
            </div>
            {/^(localhost|127\.)/.test(window.location.hostname) && (
              <Alert variant="warning" className="mt-3 mb-0">
                HR Suite is running on this computer only, so a public website cannot reach it. Deploy it first, then copy the code from the deployed address.
              </Alert>
            )}
          </div>
        )}

        <Form.Select aria-label="Filter by status" className="mb-3" style={{ maxWidth: 220 }} value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">All jobs</option>
          {['Open', 'Draft', 'Closed'].map((s) => <option key={s} value={s}>{s}</option>)}
        </Form.Select>

        {rows === null && !err && <p>Loading jobs…</p>}
        {rows && !shown.length && <div className="hire-card">No jobs here yet.{canEdit && ' Use “New job” to add one.'}</div>}
        {shown.map((job) => (
          <div className="hire-card hire-row" key={job._id}>
            <div>
              <h2>{job.title} <Badge bg={tone[job.status]}>{job.status === 'Open' ? 'Live' : job.status}</Badge></h2>
              <p className="hire-muted">{[job.code, job.team, job.workLocation, job.employmentType, job.experience].filter(Boolean).join(' · ')}</p>
              <Link to={`/recruitment?jobId=${job._id}`}>
                {job.applicants} applicant{job.applicants === 1 ? '' : 's'}{job.newApplicants ? ` (${job.newApplicants} new)` : ''}
              </Link>
            </div>
            {canEdit && (
              <div className="hire-actions">
                {job.status === 'Open'
                  ? <Button size="sm" variant="outline-secondary" disabled={busy === job._id} onClick={() => setStatus(job, 'Closed')}>Close job</Button>
                  : <Button size="sm" variant="success" disabled={busy === job._id} onClick={() => setStatus(job, 'Open')}>{job.status === 'Closed' ? 'Reopen' : 'Publish'}</Button>}
                <Button size="sm" variant="outline-secondary" onClick={() => { setFormErr(''); setForm({ ...emptyJob, ...job }); }}>Edit</Button>
                {!job.applicants && <Button size="sm" variant="outline-danger" disabled={busy === job._id} onClick={() => remove(job)}>Delete</Button>}
              </div>
            )}
          </div>
        ))}

        <Modal show={Boolean(form)} onHide={() => setForm(null)} centered size="lg" scrollable>
          {form && (
            <Form onSubmit={save} className="d-contents">
              <Modal.Header closeButton><Modal.Title>{form._id ? 'Edit job' : 'New job'}</Modal.Title></Modal.Header>
              <Modal.Body style={{ maxHeight: '65vh', overflowY: 'auto' }}>
                {formErr && <Alert variant="danger">{formErr}</Alert>}
                {field('title', 'Job title *', { required: true })}
                <Row>
                  <Col md={6}>{field('code', 'Job code', { placeholder: 'ENG-01' })}</Col>
                  <Col md={6}>
                    {field('team', 'Team / department', { list: 'job-teams', placeholder: 'Engineering', maxLength: 60 })}
                    <datalist id="job-teams">
                      {[...new Set(['Engineering', 'Design', 'Business', ...(rows || []).map((job) => job.team).filter(Boolean)])].map((t) => <option key={t} value={t} />)}
                    </datalist>
                  </Col>
                  <Col md={6}>{field('workLocation', 'Location', { placeholder: 'Ahmedabad / Remote', maxLength: 120 })}</Col>
                  <Col md={6}>{field('experience', 'Experience', { placeholder: '2–4 years', maxLength: 60 })}</Col>
                  <Col md={6}>
                    <Form.Group className="mb-3" controlId="job-type">
                      <Form.Label>Employment type</Form.Label>
                      <Form.Select value={form.employmentType} onChange={(e) => setForm({ ...form, employmentType: e.target.value })}>
                        {['Full-Time', 'Part-Time', 'Contract', 'Intern', 'Temporary'].map((t) => <option key={t}>{t}</option>)}
                      </Form.Select>
                    </Form.Group>
                  </Col>
                </Row>
                {field('description', 'About the role', { as: 'textarea', rows: 4 })}
                {field('requirements', 'Requirements', { as: 'textarea', rows: 4 })}
                <Form.Group controlId="job-status">
                  <Form.Label>Status</Form.Label>
                  <Form.Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                    <option value="Draft">Draft (not visible)</option>
                    <option value="Open">Open (live on careers page)</option>
                    <option value="Closed">Closed (not visible)</option>
                  </Form.Select>
                </Form.Group>
              </Modal.Body>
              <Modal.Footer>
                <Button variant="secondary" onClick={() => setForm(null)}>Cancel</Button>
                <Button type="submit" disabled={busy === 'save'}>{busy === 'save' ? 'Saving…' : 'Save job'}</Button>
              </Modal.Footer>
            </Form>
          )}
        </Modal>
      </Container>
    </ProtectedRoute>
  );
}
