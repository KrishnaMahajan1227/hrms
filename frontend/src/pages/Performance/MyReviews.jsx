import { apiBase } from '../../api';
// frontend/src/pages/Performance/MyReviews.jsx
import { useEffect, useState } from 'react';
import { Container, Card, Table, Button, Badge, Spinner, Alert, Modal, Form } from 'react-bootstrap';
import axios from 'axios';
import ProtectedRoute from '../../components/ProtectedRoute';

const api = (p) => `${apiBase}${p}`;
const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });

// Fallback question set if template questions are not present on the review payload
const DEFAULT_QUESTIONS = [
  { key: 'delivery', label: 'Delivery & Reliability' },
  { key: 'quality', label: 'Quality of Work' },
  { key: 'ownership', label: 'Ownership & Initiative' },
  { key: 'teamwork', label: 'Teamwork & Collaboration' },
  { key: 'communication', label: 'Communication' },
];

export default function MyReviews() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const [show, setShow] = useState(false);
  const [active, setActive] = useState(null);

  // form state for the self review modal
  const [form, setForm] = useState({ ratings: [], comments: '' });
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    setErr('');
    setMsg('');
    try {
      const res = await axios.get(api('/api/performance/me/reviews'), authHeaders());
      setRows(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      setErr(e?.response?.data?.message || 'Failed to load reviews');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  // Derive questions from review.cycleId.templateId.sections if available, otherwise fallback
  const deriveQuestions = (review) => {
    const sections = review?.cycleId?.templateId?.sections;
    if (Array.isArray(sections) && sections.length) {
      const map = new Map();
      sections.forEach(sec => {
        (sec?.questions || []).forEach(q => {
          const key = String(q?.key || '').trim();
          const label = String(q?.label || key).trim();
          if (key && !map.has(key)) map.set(key, { key, label });
        });
      });
      const arr = Array.from(map.values());
      if (arr.length) return arr;
    }
    return DEFAULT_QUESTIONS;
  };

  const open = (review) => {
    setActive(review);
    setErr('');
    setMsg('');
    const questions = deriveQuestions(review);

    // If there is an existing self submission, prefill; otherwise seed with score=3
    const prior = Array.isArray(review?.self?.ratings) ? review.self.ratings : [];
    const priorMap = new Map(prior.map(r => [String(r.key), Number(r.score)]));

    const seeded = questions.map(q => ({
      key: q.key,
      score: Number.isFinite(priorMap.get(q.key)) ? priorMap.get(q.key) : 3,
    }));

    setForm({
      ratings: seeded,
      comments: typeof review?.self?.comments === 'string' ? review.self.comments : '',
    });
    setShow(true);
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
      // Build compact payload for backend
      const ratings = (form.ratings || [])
        .map(r => ({ key: String(r.key), score: Number(r.score) }))
        .filter(r => r.key && Number.isFinite(r.score) && r.score >= 1 && r.score <= 5);

      await axios.put(
        api(`/api/performance/me/reviews/${active._id}/self`),
        { ratings, comments: form.comments || '' },
        authHeaders()
      );

      setMsg('Self review submitted.');
      setShow(false);
      await load();
    } catch (e) {
      // surface validation messages from server when present
      const serverMsg =
        e?.response?.data?.message ||
        (Array.isArray(e?.response?.data?.errors) && e.response.data.errors[0]?.msg) ||
        'Submit failed';
      setErr(serverMsg);
    } finally {
      setSaving(false);
    }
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

  return (
    <ProtectedRoute roles={['Employee', 'Manager', 'HR', 'Admin']} modules={['PerformanceEmployee']}>
      <Container className="mt-4">
        <h3>My Reviews</h3>
        {err && <Alert variant="danger">{err}</Alert>}
        {msg && <Alert variant="success">{msg}</Alert>}

        <Card>
          <Card.Body>
            {loading ? (
              <div className="text-center py-4">
                <Spinner animation="border" />
              </div>
            ) : (
              <Table bordered responsive hover>
                <thead>
                  <tr>
                    <th>Cycle</th>
                    <th>Period</th>
                    <th>Status</th>
                    <th style={{ width: 180 }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length ? (
                    rows.map((r) => (
                      <tr key={r._id}>
                        <td>{r.cycleId?.name || '—'}</td>
                        <td>
                          {r.cycleId
                            ? `${new Date(r.cycleId.periodStart).toLocaleDateString()} — ${new Date(r.cycleId.periodEnd).toLocaleDateString()}`
                            : '—'}
                        </td>
                        <td>
                          <Badge bg={statusBadge(r.status)}>{r.status}</Badge>
                        </td>
                        <td>
                          {r.status === 'Pending' ? (
                            <Button size="sm" onClick={() => open(r)}>
                              Fill Self Review
                            </Button>
                          ) : r.status === 'Self_Submitted' ? (
                            <Button size="sm" variant="outline-secondary" onClick={() => open(r)}>
                              Edit & Resubmit
                            </Button>
                          ) : (
                            <span className="text-muted small">—</span>
                          )}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="4" className="text-muted">
                        No reviews yet
                      </td>
                    </tr>
                  )}
                </tbody>
              </Table>
            )}
          </Card.Body>
        </Card>

        {/* Self Review Modal */}
        <Modal show={show} onHide={() => setShow(false)} centered>
          <Modal.Header closeButton>
            <Modal.Title>Self Review</Modal.Title>
          </Modal.Header>
          <Modal.Body>
            {!active ? (
              <div className="text-center py-4">
                <Spinner animation="border" />
              </div>
            ) : (
              <>
                {(form.ratings || []).map((r, idx) => (
                  <div key={r.key} className="mb-3">
                    <div className="fw-semibold text-capitalize">
                      {r.key.replace(/_/g, ' ')}
                    </div>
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
              </>
            )}
          </Modal.Body>
          <Modal.Footer>
            <Button variant="secondary" onClick={() => setShow(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={saving}>
              {saving ? 'Submitting…' : 'Submit'}
            </Button>
          </Modal.Footer>
        </Modal>
      </Container>
    </ProtectedRoute>
  );
}
