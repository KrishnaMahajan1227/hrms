import { apiBase } from '../../api';
import { useCallback, useEffect, useState } from 'react';
import { Container, Card, Row, Col, Form, Table, Button, Badge, Spinner, Alert, Modal } from 'react-bootstrap';
import axios from 'axios';
import ProtectedRoute from '../../components/ProtectedRoute';

const api = (p) => `${apiBase}${p}`;
const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });

export default function ReviewBrowser({ scope='admin' /* 'admin' | 'manager' */ }) {
  const [cycles, setCycles] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [rows, setRows] = useState([]);

  const [filters, setFilters] = useState({ cycleId:'', employeeId:'', status:'' });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [, setBusy] = useState(false);

  const [detail, setDetail] = useState(null); // review detail
  const [show, setShow] = useState(false);

  const base = scope === 'admin' ? '/api/performance/admin' : '/api/performance/manager';

  const loadMeta = useCallback(async () => {
    try {
      const [c, e] = await Promise.all([
        axios.get(api(`${base}/cycles`), authHeaders()), // cycles (HR/Admin endpoint; readable to manager too if you prefer)
        axios.get(api('/api/employees'), authHeaders()),
      ]);
      setCycles(Array.isArray(c.data) ? c.data : []);
      setEmployees(Array.isArray(e.data) ? e.data : []);
    } catch { /* Filters are optional. */ }
  }, [base]);

  const search = useCallback(async () => {
    setLoading(true); setErr(''); setMsg('');
    try {
      const q = new URLSearchParams();
      if (filters.cycleId) q.set('cycleId', filters.cycleId);
      if (filters.employeeId) q.set('employeeId', filters.employeeId);
      if (filters.status) q.set('status', filters.status);
      const res = await axios.get(api(`${base}/reviews?${q.toString()}`), authHeaders());
      setRows(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      setErr(e?.response?.data?.message || 'Failed to load');
    } finally { setLoading(false); }
  }, [base, filters]);

  const openDetail = async (id) => {
    setBusy(true); setErr('');
    try {
      const res = await axios.get(api(`${base}/reviews/${id}`), authHeaders());
      setDetail(res.data); setShow(true);
    } catch (e) {
      setErr(e?.response?.data?.message || 'Failed to load detail');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => { loadMeta(); }, [loadMeta]);
  useEffect(() => { search(); }, [search]);

  const statusBadge = (s) => (
    <Badge bg={ s==='Pending' ? 'secondary' :
               s==='Self_Submitted' ? 'info' :
               s==='Manager_Submitted' ? 'warning' :
               s==='Calibrated' ? 'primary' : 'success' }>
      {s}
    </Badge>
  );

  return (
    <ProtectedRoute roles={scope==='admin' ? ['HR','Admin'] : ['Manager','HR','Admin']} modules={[scope==='admin' ? 'PerformanceAdmin' : 'PerformanceManager']}>
      <Container className="mt-4">
        <h3>{scope==='admin' ? 'Performance — Reviews (Admin)' : 'Performance — Reviews (Manager)'}</h3>
        {err && <Alert variant="danger">{err}</Alert>}
        {msg && <Alert variant="success">{msg}</Alert>}

        <Card className="mb-3">
          <Card.Body>
            <Row className="g-2">
              <Col md={4}>
                <Form.Label>Cycle</Form.Label>
                <Form.Select value={filters.cycleId} onChange={e=>setFilters({...filters, cycleId:e.target.value})}>
                  <option value="">All</option>
                  {cycles.map(c => <option key={c._id} value={c._id}>{c.name}</option>)}
                </Form.Select>
              </Col>
              <Col md={4}>
                <Form.Label>Employee</Form.Label>
                <Form.Select value={filters.employeeId} onChange={e=>setFilters({...filters, employeeId:e.target.value})}>
                  <option value="">All</option>
                  {employees.map(e => <option key={e._id} value={e._id}>{e.name}</option>)}
                </Form.Select>
              </Col>
              <Col md={4}>
                <Form.Label>Status</Form.Label>
                <Form.Select value={filters.status} onChange={e=>setFilters({...filters, status:e.target.value})}>
                  <option value="">All</option>
                  {['Pending','Self_Submitted','Manager_Submitted','Calibrated','Closed'].map(s => <option key={s} value={s}>{s}</option>)}
                </Form.Select>
              </Col>
            </Row>
          </Card.Body>
        </Card>

        <Card>
          <Card.Body>
            {loading ? <div className="text-center py-4"><Spinner animation="border"/></div> : (
              <Table bordered responsive hover>
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Cycle</th>
                    <th>Status</th>
                    <th style={{width:120}}>Action</th>
                  </tr>
                </thead>
                <tbody>
                {rows.length ? rows.map(r => (
                  <tr key={r._id}>
                    <td>
                      <div className="fw-semibold">{r.employeeId?.name}</div>
                      <div className="small text-muted">{r.employeeId?.designation} • {r.employeeId?.department}</div>
                    </td>
                    <td>{r.cycleId?.name}</td>
                    <td>{statusBadge(r.status)}</td>
                    <td><Button size="sm" onClick={()=>openDetail(r._id)}>View</Button></td>
                  </tr>
                )) : <tr><td colSpan="4" className="text-muted">No reviews</td></tr>}
                </tbody>
              </Table>
            )}
          </Card.Body>
        </Card>

        {/* Detail Modal */}
        <Modal show={show} onHide={()=>setShow(false)} size="lg" centered>
          <Modal.Header closeButton><Modal.Title>Review Details</Modal.Title></Modal.Header>
          <Modal.Body>
            {!detail ? <div className="text-center py-4"><Spinner animation="border"/></div> : (
              <>
                <div className="mb-2">
                  <div className="fw-semibold">{detail.employee?.name}</div>
                  <div className="small text-muted">{detail.employee?.designation} • {detail.employee?.department}</div>
                  <div className="small">Cycle: {detail.cycle?.name} ({detail.cycle?.periodStart ? new Date(detail.cycle.periodStart).toLocaleDateString() : ''} — {detail.cycle?.periodEnd ? new Date(detail.cycle.periodEnd).toLocaleDateString() : ''})</div>
                  <div className="mt-1">{statusBadge(detail.status)}</div>
                </div>

                {/* Template-driven sections */}
                {(detail.template?.sections || []).map((sec, i)=>(
                  <Card className="mb-2" key={i}>
                    <Card.Header className="py-2">{sec.title}</Card.Header>
                    <Card.Body>
                      <Table size="sm" bordered responsive>
                        <thead>
                          <tr>
                            <th>Question</th>
                            <th>Self</th>
                            <th>Manager</th>
                            <th>Peers (avg)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(sec.questions || []).map(q=>{
                            const s = (detail.self?.ratings || []).find(x=>x.key===q.key)?.score ?? '';
                            const m = (detail.manager?.ratings || []).find(x=>x.key===q.key)?.score ?? '';
                            const pScores = (detail.peers || [])
                              .map(p => (p.ratings || []).find(x=>x.key===q.key)?.score)
                              .filter(v => Number.isFinite(v));
                            const pAvg = pScores.length ? (pScores.reduce((a,b)=>a+b,0)/pScores.length).toFixed(2) : '';
                            return (
                              <tr key={q.key}>
                                <td>{q.label || q.key}</td>
                                <td>{s}</td>
                                <td>{m}</td>
                                <td>{pAvg}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </Table>
                    </Card.Body>
                  </Card>
                ))}

                <Card className="mb-2">
                  <Card.Header className="py-2">Comments</Card.Header>
                  <Card.Body>
                    <div className="mb-2"><b>Self:</b> {detail.self?.comments || <span className="text-muted">—</span>}</div>
                    <div className="mb-2"><b>Manager:</b> {detail.manager?.comments || <span className="text-muted">—</span>}</div>
                    <div><b>Peers:</b>
                      <ul className="mb-0">
                        {(detail.peers || []).map((p,i)=>(
                          <li key={i}>{p.comments || <span className="text-muted">—</span>}</li>
                        ))}
                      </ul>
                    </div>
                  </Card.Body>
                </Card>

                <Card>
                  <Card.Header className="py-2">Final</Card.Header>
                  <Card.Body>
                    <div><b>Final Rating:</b> {detail.final?.rating ?? '—'}</div>
                    <div><b>Calibration Notes:</b> {detail.final?.notes || '—'}</div>
                  </Card.Body>
                </Card>
              </>
            )}
          </Modal.Body>
        </Modal>
      </Container>
    </ProtectedRoute>
  );
}
