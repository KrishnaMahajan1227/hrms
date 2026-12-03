import { apiBase } from '../api';
import { useEffect, useState } from 'react';
import { Container, Row, Col, Card, Form, Button, Alert, Spinner, Badge } from 'react-bootstrap';

const api = (p) => `${apiBase}${p}`;
const fallbackTenant = import.meta.env.VITE_TENANT_ID || '';

export default function ApplyJob() {
  const [tenant, setTenant] = useState('');
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [applyBusy, setApplyBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const [f, setF] = useState({
    name: '',
    email: '',
    phone: '',
    jobId: '',
    resumeUrl: '',
    notes: '',
  });

  useEffect(() => {
    const company = new URLSearchParams(window.location.search).get('company');
    if (company) { setTenant(company); return; }
    fetch(api('/api/public/config')).then(r => { if (!r.ok) throw new Error(); return r.json(); })
      .then(config => setTenant(config.tenantId || fallbackTenant)).catch(() => setErr('Could not load the careers page.'));
  }, []);
  useEffect(() => {
    if (!tenant) return;
    setLoading(true);
    fetch(api(`/api/public/jobs?tenantId=${encodeURIComponent(tenant)}`))
      .then(response => {
        if (!response.ok) throw new Error('Could not load open positions');
        return response.json();
      })
      .then(rows => setJobs(Array.isArray(rows) ? rows : []))
      .catch(() => setErr('Could not load open positions. Refresh to try again.'))
      .finally(() => setLoading(false));
  }, [tenant]);

  const onChange = (e) => setF({ ...f, [e.target.name]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setErr(''); setMsg('');

    if (!tenant) { setErr('This careers page has no company assigned. Contact HR for the application link.'); return; }
    if (!f.name.trim()) { setErr('Please enter your name.'); return; }

    setApplyBusy(true);
    try {
      const res = await fetch(api('/api/public/candidates/apply'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId: tenant, ...f }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || data?.errors?.[0]?.msg || 'Application failed');

      setMsg('Application submitted successfully! Our team will contact you.');
      setF({ name:'', email:'', phone:'', jobId:'', resumeUrl:'', notes:'' });
    } catch (e2) {
      setErr(e2.message || 'Application failed');
    } finally {
      setApplyBusy(false);
    }
  };

  return (
    <Container className="mt-4">
      <Row className="g-4">
        <Col md={6}>
          <h2>Open Positions</h2>
          <Card>
            <Card.Body>
              {loading ? (
                <div><Spinner size="sm" /> Loading jobs…</div>
              ) : jobs.length ? (
                <div className="d-flex flex-column gap-3">
                  {jobs.map(j => (
                    <Card key={j._id} className="border-0 border-start border-4" style={{ borderLeftColor: '#0d6efd' }}>
                      <Card.Body className="py-2">
                        <div className="d-flex justify-content-between align-items-center">
                          <div>
                            <div className="fw-bold">{j.title} {j.code ? <Badge bg="secondary" className="ms-2">{j.code}</Badge> : null}</div>
                            <div className="small text-muted">{j.employmentType}</div>
                          </div>
                          <Button variant="outline-primary" size="sm" onClick={() => setF(prev => ({ ...prev, jobId: j._id }))}>
                            Apply
                          </Button>
                        </div>
                        {j.description && <div className="small mt-2">{j.description}</div>}
                      </Card.Body>
                    </Card>
                  ))}
                </div>
              ) : (
                <div className="text-muted">No open positions right now.</div>
              )}
            </Card.Body>
          </Card>
        </Col>

        <Col md={6}>
          <h2>Apply Now</h2>
          {err && <Alert variant="danger">{err}</Alert>}
          {msg && <Alert variant="success">{msg}</Alert>}

          <Card>
            <Card.Body>
              <Form onSubmit={submit}>
                <Form.Group className="mb-2">
                  <Form.Label>Full Name *</Form.Label>
                  <Form.Control name="name" value={f.name} onChange={onChange} required />
                </Form.Group>

                <Row className="mb-2">
                  <Col md={6}>
                    <Form.Group>
                      <Form.Label>Email</Form.Label>
                      <Form.Control type="email" name="email" value={f.email} onChange={onChange} />
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group>
                      <Form.Label>Phone</Form.Label>
                      <Form.Control name="phone" value={f.phone} onChange={onChange} />
                    </Form.Group>
                  </Col>
                </Row>

                <Form.Group className="mb-2">
                  <Form.Label>Position</Form.Label>
                  <Form.Select name="jobId" value={f.jobId} onChange={onChange}>
                    <option value="">Any / General</option>
                    {jobs.map(j => (
                      <option key={j._id} value={j._id}>
                        {j.title}{j.code ? ` (${j.code})` : ''} — {j.employmentType}
                      </option>
                    ))}
                  </Form.Select>
                </Form.Group>

                <Form.Group className="mb-2">
                  <Form.Label>Resume Link (URL)</Form.Label>
                  <Form.Control
                    name="resumeUrl"
                    value={f.resumeUrl}
                    onChange={onChange}
                    placeholder="Paste a link to your résumé"
                  />
                </Form.Group>

                <Form.Group className="mb-3">
                  <Form.Label>Notes</Form.Label>
                  <Form.Control as="textarea" rows={3} name="notes" value={f.notes} onChange={onChange} />
                </Form.Group>

                <Button type="submit" disabled={applyBusy}>
                  {applyBusy ? 'Submitting…' : 'Submit Application'}
                </Button>
              </Form>
            </Card.Body>
          </Card>
        </Col>
      </Row>
    </Container>
  );
}
