import { apiBase } from '../../api';
// frontend/src/pages/Performance/TeamReviews.jsx
import { useContext, useEffect, useState } from 'react';
import { Container, Card, Table, Button, Badge, Spinner, Alert, Modal, Form } from 'react-bootstrap';
import axios from 'axios';
import ProtectedRoute from '../../components/ProtectedRoute';
import { AuthContext } from '../../context/authContext';

const api = (p) => `${apiBase}${p}`;
const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });

const DEFAULT_QUESTIONS = [
  { key: 'delivery', label: 'Delivery & Reliability' },
  { key: 'quality', label: 'Quality of Work' },
  { key: 'ownership', label: 'Ownership & Initiative' },
  { key: 'teamwork', label: 'Teamwork & Collaboration' },
  { key: 'communication', label: 'Communication' },
];

export default function TeamReviews() {
  const { user } = useContext(AuthContext) || {};
  const isHR = user?.role === 'HR' || user?.role === 'Admin';

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const [show, setShow] = useState(false);
  const [active, setActive] = useState(null);
  const [form, setForm] = useState({ ratings: [], comments: '' });
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    setErr('');
    setMsg('');
    try {
      const res = await axios.get(api('/api/performance/manager/reviews'), authHeaders());
      setRows(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      setErr(e?.response?.data?.message || 'Failed to load team reviews');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  const deriveQuestions = (review) => {
    const sections = review?.cycleId?.templateId?.sections;
    if (Array.isArray(sections) && sections.length) {
      const map = new Map();
      sections.forEach(sec => (sec?.questions || []).forEach(q => {
        const key = String(q?.key || '').trim();
        const label = String(q?.label || key).trim();
        if (key && !map.has(key)) map.set(key, { key, label });
      }));
      const arr = Array.from(map.values());
      if (arr.length) return arr;
    }
    return DEFAULT_QUESTIONS;
  };

  const open = (review) => {
    setActive(review);
    setErr('');
    setMsg('');

    const qs = deriveQuestions(review);

    // Prefill from previous manager submission if any
    const prior = Array.isArray(review?.manager?.ratings) ? review.manager.ratings : [];
    const priorMap = new Map(prior.map(r => [String(r.key), Number(r.score)]));
    const seeded = qs.map(q => ({
      key: q.key,
      score: Number.isFinite(priorMap.get(q.key)) ? priorMap.get(q.key) : 3,
    }));

    setForm({
      ratings: seeded,
      comments: typeof review?.manager?.comments === 'string' ? review.manager.comments : '',
    });
    setShow(true);
  };

  const statusBadge = (s) => {
    const map = {
      Pending: 'secondary',
      Self_Submitted: 'info',
      Manager_Submitted: 'warning',
      Calibrated: 'primary',
      Closed: 'success',
    };
    return map[s] || 'secondary';
  };

  const changeScore = (idx, val) => {
    const v = Number(val);
    const next = [...form.ratings];
    next[idx] = { ...next[idx], score: v };
    setForm({ ...form, ratings: next });
  };

  const submit = async () => {
    if (!active?._id) return;
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const ratings = (form.ratings || [])
        .map(r => ({ key: String(r.key), score: Number(r.score) }))
        .filter(r => r.key && Number.isFinite(r.score) && r.score >= 1 && r.score <= 5);

      // NOTE:
      // Backend route in your current routes file is under /admin and gated by HR_ONLY.
      // If you later move it under `/manager/reviews/:id/manager`, just switch the URL below.
// Decide endpoint based on role
const submitUrl = isHR
  ? api(`/api/performance/admin/reviews/${active._id}/manager`)
  : api(`/api/performance/manager/reviews/${active._id}/manager`);


      await axios.put(submitUrl, { ratings, comments: form.comments || '' }, authHeaders());

      setMsg('Manager review submitted.');
      setShow(false);
      await load();
    } catch (e) {
      const serverMsg =
        e?.response?.data?.message ||
        (Array.isArray(e?.response?.data?.errors) && e.response.data.errors[0]?.msg) ||
        'Submit failed';
      setErr(serverMsg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ProtectedRoute roles={['Manager', 'HR', 'Admin']} modules={['PerformanceManager']}>
      <Container className="mt-4">
        <h3>Team Reviews</h3>
        {err && <Alert variant="danger">{err}</Alert>}
        {msg && <Alert variant="success">{msg}</Alert>}

        <Card>
          <Card.Body>
            {loading ? (
              <div className="text-center py-4"><Spinner animation="border" /></div>
            ) : (
              <Table bordered responsive hover>
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Cycle</th>
                    <th>Status</th>
                    <th style={{ width: 200 }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length ? rows.map(r => (
                    <tr key={r._id}>
                      <td>
                        <div className="fw-semibold">{r.employeeId?.name || '—'}</div>
                        <div className="small text-muted">
                          {r.employeeId?.designation || ''} • {r.employeeId?.department || ''}
                        </div>
                      </td>
                      <td>{r.cycleId?.name || '—'}</td>
                      <td><Badge bg={statusBadge(r.status)}>{r.status}</Badge></td>
                      <td>
                        {r.status === 'Self_Submitted' ? (
                          <Button
                            size="sm"
                            onClick={() => open(r)}
                            title={isHR ? '' : 'If you get 403, expose manager submit route server-side.'}
                          >
                            {isHR ? 'Fill/Submit (Manager)' : 'Fill Manager Review'}
                          </Button>
                        ) : r.status === 'Manager_Submitted' ? (
                          <Button size="sm" variant="outline-secondary" onClick={() => open(r)}>
                            Edit & Resubmit
                          </Button>
                        ) : (
                          <span className="text-muted small">—</span>
                        )}
                      </td>
                    </tr>
                  )) : (
                    <tr><td colSpan="4" className="text-muted">No reviews</td></tr>
                  )}
                </tbody>
              </Table>
            )}
          </Card.Body>
        </Card>

        {/* Manager Review Modal */}
        <Modal show={show} onHide={() => setShow(false)} centered>
          <Modal.Header closeButton><Modal.Title>Manager Review</Modal.Title></Modal.Header>
          <Modal.Body>
            {(form.ratings || []).map((r, idx) => (
              <div key={r.key} className="mb-3">
                <div className="fw-semibold text-capitalize">{r.key.replace(/_/g, ' ')}</div>
                <Form.Range
                  min={1}
                  max={5}
                  step={1}
                  value={r.score}
                  onChange={(e) => changeScore(idx, e.target.value)}
                />
                <div className="small text-muted">Score: {r.score}</div>
              </div>
            ))}
            <Form.Label>Overall comments</Form.Label>
            <Form.Control
              as="textarea"
              rows={3}
              value={form.comments}
              onChange={(e) => setForm({ ...form, comments: e.target.value })}
            />
          </Modal.Body>
          <Modal.Footer>
            <Button variant="secondary" onClick={() => setShow(false)} disabled={saving}>Cancel</Button>
            <Button onClick={submit} disabled={saving}>{saving ? 'Submitting…' : 'Submit'}</Button>
          </Modal.Footer>
        </Modal>
      </Container>
    </ProtectedRoute>
  );
}
