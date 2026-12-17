import {Link} from 'react-router-dom';
import { apiBase } from '../../api';
// frontend/src/pages/Performance/AdminCycles.jsx
import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  Container, Card, Row, Col, Button, Form, Table, Alert, Spinner, Badge, Modal, InputGroup
} from 'react-bootstrap';
import axios from 'axios';
import ProtectedRoute from '../../components/ProtectedRoute';
import { AuthContext } from '../../context/authContext';

const api = (p) => `${apiBase}${p}`;
const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });

const fmtDate = (d) => {
  try { return new Date(d).toLocaleDateString(); } catch { return ''; }
};

const statusBadge = (s) =>
  s === 'Draft' ? 'secondary' :
  s === 'Open' ? 'info' :
  s === 'Calibration' ? 'warning' :
  'success';

export default function AdminCycles() {
  const { user } = useContext(AuthContext) || {};

  // data
  const [cycles, setCycles] = useState([]);
  const [employees, setEmployees] = useState([]);

  // ui state
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // create cycle
  const [form, setForm] = useState({ name: '', periodStart: '', periodEnd: '' });

  // generate reviews modal
  const [showGen, setShowGen] = useState(false);
  const [genCycleId, setGenCycleId] = useState('');
  const [selected, setSelected] = useState([]);
  const [empFilter, setEmpFilter] = useState('');

  // derived
  const filteredEmployees = useMemo(() => {
    const q = empFilter.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(e =>
      (e.name || '').toLowerCase().includes(q) ||
      (e.email || '').toLowerCase().includes(q) ||
      (e.department || '').toLowerCase().includes(q) ||
      (e.designation || '').toLowerCase().includes(q)
    );
  }, [employees, empFilter]);

  const allVisibleSelected = useMemo(() => (
    filteredEmployees.length > 0 &&
    filteredEmployees.every(e => selected.includes(e._id))
  ), [filteredEmployees, selected]);

  // helpers
  const shoot = useCallback(async (fn) => {
    setErr(''); setMsg('');
    try { await fn(); }
    catch (e) {
      const payload = e?.response?.data;
      // show express-validator arrays nicely
      if (payload?.errors && Array.isArray(payload.errors)) {
        setErr(payload.errors.map(x => x.msg || `${x.path || 'field'} invalid`).join(', '));
      } else {
        setErr(payload?.message || 'Something went wrong');
      }
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setErr(''); setMsg('');
    await shoot(async () => {
      const [cRes, eRes] = await Promise.all([
        axios.get(api('/api/performance/admin/cycles'), authHeaders()),
        axios.get(api('/api/employees'), authHeaders()),
      ]);
      setCycles(Array.isArray(cRes.data) ? cRes.data : []);
      setEmployees(Array.isArray(eRes.data) ? eRes.data : []);
    });
    setLoading(false);
  }, [shoot]);

  useEffect(() => { load(); }, [load]);

  // ----- actions -----
  const create = async (e) => {
    e.preventDefault();
    // local validation before server
    if (!form.name.trim()) return setErr('Name is required');
    if (!form.periodStart || !form.periodEnd) return setErr('Period start/end are required');
    if (new Date(form.periodStart) > new Date(form.periodEnd)) return setErr('End date must be after start date');

    setBusy(true);
    await shoot(async () => {
      await axios.post(api('/api/performance/admin/cycles'), {
        name: form.name.trim(),
        periodStart: form.periodStart, // backend accepts periodStart/periodEnd
        periodEnd: form.periodEnd
      }, authHeaders());
      setForm({ name: '', periodStart: '', periodEnd: '' });
      await load();
      setMsg('Cycle created');
    });
    setBusy(false);
  };

  const openCycle = async (id) => {
    setBusy(true);
    await shoot(async () => {
      await axios.put(api(`/api/performance/admin/cycles/${id}/open`), {}, authHeaders());
      await load();
      setMsg('Cycle opened');
    });
    setBusy(false);
  };

  const moveCalibration = async (id) => {
    if(!window.confirm('Start calibration? This locks self and manager submissions for the cycle.'))return;
    setBusy(true);
    await shoot(async () => {
      await axios.put(api(`/api/performance/admin/cycles/${id}/calibrate`), {}, authHeaders());
      await load();
      setMsg('Cycle moved to Calibration');
    });
    setBusy(false);
  };

  const closeCycle = async (id) => {
    if (!window.confirm('Close this cycle? All reviews will be frozen.')) return;
    setBusy(true);
    await shoot(async () => {
      await axios.put(api(`/api/performance/admin/cycles/${id}/close`), {}, authHeaders());
      await load();
      setMsg('Cycle closed');
    });
    setBusy(false);
  };

  const openGenerate = (id) => {
    setGenCycleId(id);
    setSelected([]);
    setEmpFilter('');
    setShowGen(true);
  };

  const toggleSelect = (id) => {
    setSelected(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      // unselect visible
      const visIds = new Set(filteredEmployees.map(e => e._id));
      setSelected(prev => prev.filter(id => !visIds.has(id)));
    } else {
      // add all visible
      const add = filteredEmployees.map(e => e._id);
      setSelected(prev => Array.from(new Set([...prev, ...add])));
    }
  };

  const generate = async () => {
    if (!genCycleId) return setErr('No cycle selected');
    if (!selected.length) return setErr('Please select at least one employee');

    setBusy(true);
    await shoot(async () => {
      const {data}=await axios.post(api(`/api/performance/admin/cycles/${genCycleId}/generate`), { employeeIds: selected }, authHeaders());

      setShowGen(false);
      setSelected([]);
      await load();
      setMsg(data.created?`Generated ${data.created} review(s).`:"Everyone selected already has a review in this cycle.");
    });
    setBusy(false);
  };

  // ----- UI -----
  return (
    <ProtectedRoute roles={['HR','Admin']} modules={['PerformanceAdmin']}>
      <Container className="mt-4">
        <div className="d-flex justify-content-between align-items-center mb-2">
          <h3 className="mb-0">Performance — Cycles</h3>
          <div className="small text-muted">Logged in as: <b>{user?.name}</b></div>
        </div>

        {err && <Alert variant="danger" onClose={()=>setErr('')} dismissible>{err}</Alert>}
        {msg && <Alert variant="success" onClose={()=>setMsg('')} dismissible>{msg}</Alert>}

        <p><Link to="/performance/team-reviews">View team reviews and finalize ratings →</Link></p>
        <Card className="mb-3">
          <Card.Header>Create Cycle</Card.Header>
          <Card.Body>
            <Form onSubmit={create}>
              <Row className="g-2">
                <Col md={4}>
                  <Form.Label>Name</Form.Label>
                  <Form.Control
                    value={form.name}
                    onChange={(e)=>setForm(f => ({ ...f, name: e.target.value }))}
                    placeholder="e.g. H1 2026"
                    required
                  />
                </Col>
                <Col md={4}>
                  <Form.Label>Period Start</Form.Label>
                  <Form.Control
                    type="date"
                    value={form.periodStart}
                    onChange={(e)=>setForm(f => ({ ...f, periodStart: e.target.value }))}
                    required
                  />
                </Col>
                <Col md={4}>
                  <Form.Label>Period End</Form.Label>
                  <Form.Control
                    type="date"
                    value={form.periodEnd}
                    onChange={(e)=>setForm(f => ({ ...f, periodEnd: e.target.value }))}
                    required
                  />
                </Col>
              </Row>
              <div className="mt-3 d-flex gap-2">
                <Button type="submit" disabled={busy}>
                  {busy ? 'Saving…' : 'Create'}
                </Button>
                <Button
                  variant="outline-secondary"
                  type="button"
                  disabled={busy}
                  onClick={() => setForm({ name:'', periodStart:'', periodEnd:'' })}
                >
                  Clear
                </Button>
              </div>
              <div className="small text-muted mt-2">
                Open the cycle, generate reviews, then use Team reviews to finalize ratings during calibration.
              </div>
            </Form>
          </Card.Body>
        </Card>

        {/* List Cycles */}
        <Card>
          <Card.Header>Cycles</Card.Header>
          <Card.Body>
            {loading ? (
              <div className="text-center py-4"><Spinner animation="border" /></div>
            ) : (
              <Table bordered responsive hover>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Period</th>
                    <th>Status</th>
                    <th style={{ width: 360 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {cycles.length ? cycles.map(c => (
                    <tr key={c._id}>
                      <td className="align-middle">{c.name}</td>
                      <td className="align-middle">{fmtDate(c.periodStart)} — {fmtDate(c.periodEnd)}</td>
                      <td className="align-middle">
                        <Badge bg={statusBadge(c.status)}>{c.status}</Badge>
                      </td>
                      <td className="align-middle">
                        {c.status === 'Draft' && (
                          <Button
                            size="sm"
                            className="me-2"
                            onClick={() => openCycle(c._id)}
                            disabled={busy}
                          >
                            Open
                          </Button>
                        )}

                        {c.status === 'Open' && (
                          <>
                            <Button
                              size="sm"
                              className="me-2"
                              onClick={() => openGenerate(c._id)}
                              disabled={busy}
                            >
                              Generate Reviews
                            </Button>
                            <Button
                              size="sm"
                              variant="warning"
                              className="me-2"
                              onClick={() => moveCalibration(c._id)}
                              disabled={busy}
                            >
                              Move to Calibration
                            </Button>
                          </>
                        )}

                        {c.status === 'Calibration' && (
                          <Button
                            size="sm"
                            variant="success"
                            onClick={() => closeCycle(c._id)}
                            disabled={busy}
                          >
                            Close
                          </Button>
                        )}

                        {c.status === 'Closed' && (
                          <span className="text-muted small">—</span>
                        )}
                      </td>
                    </tr>
                  )) : (
                    <tr><td colSpan={4} className="text-muted">No cycles</td></tr>
                  )}
                </tbody>
              </Table>
            )}
          </Card.Body>
        </Card>

        {/* Generate Reviews Modal */}
        <Modal scrollable show={showGen} onHide={() => setShowGen(false)} centered size="lg">
          <Modal.Header closeButton><Modal.Title>Generate Reviews</Modal.Title></Modal.Header>
          <Modal.Body>
            {err&&<Alert variant="danger">{err}</Alert>}
            <div className="mb-2 text-muted small">
              Select employees to include in this cycle.
            </div>

            <Row className="mb-2">
              <Col md={8}>
                <InputGroup>
                  <InputGroup.Text>Search</InputGroup.Text>
                  <Form.Control
                    placeholder="name / email / department / designation"
                    value={empFilter}
                    onChange={(e)=>setEmpFilter(e.target.value)}
                  />
                </InputGroup>
              </Col>
              <Col md={4} className="text-md-end mt-2 mt-md-0">
                <Button
                  size="sm"
                  variant={allVisibleSelected ? 'outline-secondary' : 'outline-primary'}
                  onClick={toggleSelectAllVisible}
                >
                  {allVisibleSelected ? 'Unselect Visible' : 'Select All Visible'}
                </Button>
              </Col>
            </Row>

            <div style={{ maxHeight: '50vh', overflowY: 'auto', border: '1px solid #eee' }}>
              <Table bordered size="sm" className="mb-0">
                <thead>
                  <tr>
                    <th style={{ width: 40 }}></th>
                    <th>Employee</th>
                    <th style={{ width: 220 }}>Dept • Designation</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEmployees.length ? filteredEmployees.map(e => (
                    <tr key={e._id}>
                      <td className="text-center align-middle">
                        <Form.Check
                          type="checkbox"
                          checked={selected.includes(e._id)}
                          onChange={() => toggleSelect(e._id)}
                        />
                      </td>
                      <td className="align-middle">
                        <div className="fw-semibold">{e.name}</div>
                        <div className="small text-muted">{e.email}</div>
                      </td>
                      <td className="align-middle">
                        <div className="small">{e.department || '—'} • {e.designation || '—'}</div>
                      </td>
                    </tr>
                  )) : (
                    <tr><td colSpan={3} className="text-muted">No matching employees</td></tr>
                  )}
                </tbody>
              </Table>
            </div>
          </Modal.Body>
          <Modal.Footer>
            <div className="me-auto small text-muted">
              Selected: <b>{selected.length}</b> / {employees.length}
            </div>
            <Button variant="secondary" onClick={() => setShowGen(false)} disabled={busy}>Cancel</Button>
            <Button onClick={generate} disabled={busy || !selected.length}>
              {busy ? 'Generating…' : 'Generate'}
            </Button>
          </Modal.Footer>
        </Modal>
      </Container>
    </ProtectedRoute>
  );
}
