import { apiBase } from '../api';
import { useContext, useEffect, useState } from 'react';
import { Container, Card, Table, Button, Alert, Spinner, Row, Col, Form, Modal, Badge } from 'react-bootstrap';
import axios from 'axios';
import ProtectedRoute from '../components/ProtectedRoute';
import { AuthContext } from '../context/authContext';

const api = (p) => `${apiBase}${p}`;
const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });

const thisMY = () => { const d = new Date(); return { month: d.getMonth()+1, year: d.getFullYear() }; };
const badge = s => s === 'Closed' ? 'success' : 'warning';

export default function PayrollPage() {
  const { user } = useContext(AuthContext) || {};
  const role = user?.role || '';
  const canHR = role === 'Admin' || role === 'HR' || user?.duty === 'Payroll specialist';

  const [cycles, setCycles] = useState([]);
  const [active, setActive] = useState(null); // { cycle, lines }
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const [openShow, setOpenShow] = useState(false);
  const [openForm, setOpenForm] = useState({
    month: thisMY().month,
    year: thisMY().year,
    defaultMonthlyBase: 30000,      // sensible default so totals aren’t 0
    overtimePerMinute: 0,
    latePenaltyPerOccur: 0,
    lopStrategy: 'proRate',
    halfDayFactor: 0.5,
    paidStatuses: ['On-Leave'],
  });

  const [showAdj, setShowAdj] = useState(false);
  const [line, setLine] = useState(null);

  const load = async () => {
    setLoading(true); setErr('');
    try {
      const res = await axios.get(api('/api/payroll/cycles'), authHeaders());
      setCycles(Array.isArray(res.data) ? res.data : []);
    } catch (e) { setErr(e?.response?.data?.message || 'Failed to load'); }
    finally { setLoading(false); }
  };

  const viewCycle = async (id) => {
    setLoading(true); setErr(''); setMsg('');
    try {
      const res = await axios.get(api(`/api/payroll/cycles/${id}/summary`), authHeaders());
      setActive(res.data);
    } catch (e) { setErr(e?.response?.data?.message || 'Load failed'); }
    finally { setLoading(false); }
  };

  const openCycle = async (e) => {
    e.preventDefault();
    setBusy(true); setErr(''); setMsg('');
    try {
      const payload = {
        month: Number(openForm.month),
        year: Number(openForm.year),
        config: {
          defaultMonthlyBase: Number(openForm.defaultMonthlyBase || 0),
          overtimePerMinute: Number(openForm.overtimePerMinute || 0),
          latePenaltyPerOccur: Number(openForm.latePenaltyPerOccur || 0),
          lopStrategy: openForm.lopStrategy,
          halfDayFactor: Number(openForm.halfDayFactor || 0.5),
          paidStatuses: openForm.paidStatuses,
        },
      };
      await axios.post(api('/api/payroll/cycles/open'), payload, authHeaders());
      setMsg('Payroll cycle created');
      setOpenShow(false);
      await load();
    } catch (e) { setErr(e?.response?.data?.message || 'Open failed'); }
    finally { setBusy(false); }
  };

  const rebuild = async (id) => {
    if (!window.confirm('Recompute all lines for this cycle?')) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      const res = await axios.post(api(`/api/payroll/cycles/${id}/rebuild`), {}, authHeaders());
      setActive(res.data);
      setMsg('Rebuilt successfully');
    } catch (e) { setErr(e?.response?.data?.message || 'Rebuild failed'); }
    finally { setBusy(false); }
  };

  const closeCycle = async (id) => {
    if (!window.confirm('Close this cycle? Lines will be locked.')) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await axios.post(api(`/api/payroll/cycles/${id}/close`), {}, authHeaders());
      setMsg('Cycle closed');
      await viewCycle(id);
      await load();
    } catch (e) { setErr(e?.response?.data?.message || 'Close failed'); }
    finally { setBusy(false); }
  };

  // token-safe downloads
  const blobDownload = async (url, filename) => {
    const res = await axios.get(url, { ...authHeaders(), responseType: 'blob' });
    const blob = new Blob([res.data], { type: res.headers['content-type'] || 'application/octet-stream' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  };
  const exportCSV = async (id) => blobDownload(api(`/api/payroll/cycles/${id}/export`), `payroll_${id}.csv`);
  const exportPDF = async (id) => blobDownload(api(`/api/payroll/cycles/${id}/export-pdf`), `payslips_${id}.pdf`);

  const saveAdj = async (e) => {
    e.preventDefault();
    setBusy(true); setErr(''); setMsg('');
    try {
      const payload = {
        monthlyBase: Number(line.monthlyBase || 0),
        notes: line.notes || '',
        earnings: (line.earnings || []).map(x => ({ code: x.code || 'ADJ', label: x.label || 'Adj', amount: Number(x.amount || 0) })),
        deductions: (line.deductions || []).map(x => ({ code: x.code || 'ADJ', label: x.label || 'Adj', amount: Number(x.amount || 0) })),
      };
      await axios.put(api(`/api/payroll/lines/${line._id}`), payload, authHeaders());
      setMsg('Line updated'); setShowAdj(false);
      await viewCycle(active.cycle._id);
    } catch (e) { setErr(e?.response?.data?.message || 'Update failed'); }
    finally { setBusy(false); }
  };

  useEffect(()=>{ load(); }, []);

  return (
    <ProtectedRoute duties={['Payroll specialist']} roles={['Admin','HR']} modules={[]}>
      <Container className="mt-4">
        <div className="d-flex justify-content-between align-items-center mb-3">
          <h3>Payroll — Run & Payslips</h3>
          {canHR && <Button onClick={()=>setOpenShow(true)}>Open Cycle</Button>}
        </div>

        {err && <Alert variant="danger">{err}</Alert>}
        {msg && <Alert variant="success">{msg}</Alert>}

        <Row className="g-3">
          <Col lg={4}>
            <Card>
              <Card.Header>Cycles</Card.Header>
              <Card.Body style={{ maxHeight: 500, overflowY: 'auto' }}>
                {loading ? <div className="text-center py-3"><Spinner animation="border"/></div> : (
                  <Table bordered responsive hover size="sm" className="mb-0">
                    <thead><tr><th>Month</th><th>Status</th><th>Action</th></tr></thead>
                    <tbody>
                      {cycles.length ? cycles.map(c => (
                        <tr key={c._id}>
                          <td>{c.month}/{c.year}</td>
                          <td><Badge bg={badge(c.status)}>{c.status}</Badge></td>
                          <td><Button size="sm" onClick={()=>viewCycle(c._id)}>View</Button></td>
                        </tr>
                      )) : <tr><td colSpan="3">No cycles</td></tr>}
                    </tbody>
                  </Table>
                )}
              </Card.Body>
            </Card>
          </Col>

          <Col lg={8}>
            <Card>
              <Card.Header>Payroll Cycle</Card.Header>
              <Card.Body>
                {!active ? (
                  <div className="text-muted">Select a cycle to view summary.</div>
                ) : (
                  <>
                    <div className="payroll-actions d-flex flex-wrap gap-2 justify-content-between align-items-center mb-3">
                      <div>
                        <strong>{active.cycle.month}/{active.cycle.year}</strong>{' '}
                        <Badge bg={badge(active.cycle.status)}>{active.cycle.status}</Badge>
                      </div>
                      <div className="d-flex flex-wrap gap-2">
                        <Button size="sm" variant="outline-secondary" onClick={()=>exportCSV(active.cycle._id)}>CSV</Button>
                        <Button size="sm" variant="outline-secondary" onClick={()=>exportPDF(active.cycle._id)}>PDF</Button>
                        {canHR && active.cycle.status === 'Open' && (
                          <>
                            <Button size="sm" variant="warning" onClick={()=>rebuild(active.cycle._id)} disabled={busy}>Rebuild</Button>
                            <Button size="sm" variant="success" onClick={()=>closeCycle(active.cycle._id)} disabled={busy}>Close</Button>
                          </>
                        )}
                      </div>
                    </div>

                    <div style={{ maxHeight: 470, overflowY: 'auto' }}>
                      <Table bordered responsive hover size="sm">
                        <thead>
                          <tr>
                            <th>Employee</th>
                            <th>Days (Work / Pay / LOP)</th>
                            <th>OT (h)</th>
                            <th>Earnings (Basic / HRA / Sp / Allw / OT / Gross)</th>
                            <th>Deductions (PF / ESI / PT / TDS / Tot)</th>
                            <th>Net</th>
                            <th>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {active.lines.length ? active.lines.map(l => {
                            const get = (list, code) => Number(list?.find(x=>x.code===code)?.amount || 0);
                            const basic = get(l.earnings,'BASIC');
                            const hra = get(l.earnings,'HRA');
                            const sp = get(l.earnings,'SPECIAL');
                            const allw = get(l.earnings,'ALLOW');
                            const ot = get(l.earnings,'OT');
                            const pf = get(l.deductions,'PF');
                            const esi = get(l.deductions,'ESI');
                            const pt = get(l.deductions,'PT');
                            const tds = get(l.deductions,'TDS');
                            return (
                              <tr key={l._id}>
                                <td>
                                  <div className="fw-semibold">{l.employeeId?.name}</div>
                                  <div className="small text-muted">{l.employeeId?.designation} • {l.employeeId?.department}</div>
                                </td>
                                <td>{l.workingDays} / {l.payableDays} / {l.lopDays}</td>
                                <td>{l.otHours}</td>
                                <td>{basic} / {hra} / {sp} / {allw} / {ot} / {l.gross}</td>
                                <td>{pf} / {esi} / {pt} / {tds} / {l.totalDeductions}</td>
                                <td>₹ {Number(l.net || 0).toFixed(2)}</td>
                                <td>
                                  <Button size="sm" onClick={()=>{ setLine(l); setShowAdj(true); }} disabled={active.cycle.status==='Closed'}>Adjust</Button>
                                </td>
                              </tr>
                            );
                          }) : (
                            <tr><td colSpan="7">No lines</td></tr>
                          )}
                        </tbody>
                      </Table>
                    </div>
                  </>
                )}
              </Card.Body>
            </Card>
          </Col>
        </Row>

        {/* Open Cycle */}
        <Modal show={openShow} onHide={()=>setOpenShow(false)} centered>
          <Modal.Header closeButton><Modal.Title>Open Payroll Cycle</Modal.Title></Modal.Header>
          <Form onSubmit={openCycle}>
            <Modal.Body>
              <Row className="g-2">
                <Col md={6}><Form.Label>Month</Form.Label>
                  <Form.Select value={openForm.month} onChange={(e)=>setOpenForm({...openForm, month: Number(e.target.value)})}>
                    {[...Array(12)].map((_,i)=><option key={i+1} value={i+1}>{i+1}</option>)}
                  </Form.Select>
                </Col>
                <Col md={6}><Form.Label>Year</Form.Label>
                  <Form.Control type="number" value={openForm.year} onChange={(e)=>setOpenForm({...openForm, year: Number(e.target.value)})}/>
                </Col>
                <Col md={6}><Form.Label>Default Monthly Base</Form.Label>
                  <Form.Control type="number" value={openForm.defaultMonthlyBase} onChange={(e)=>setOpenForm({...openForm, defaultMonthlyBase: e.target.value})}/>
                </Col>
                <Col md={6}><Form.Label>Overtime per Minute</Form.Label>
                  <Form.Control type="number" value={openForm.overtimePerMinute} onChange={(e)=>setOpenForm({...openForm, overtimePerMinute: e.target.value})}/>
                </Col>
                <Col md={6}><Form.Label>Late Penalty / Occur</Form.Label>
                  <Form.Control type="number" value={openForm.latePenaltyPerOccur} onChange={(e)=>setOpenForm({...openForm, latePenaltyPerOccur: e.target.value})}/>
                </Col>
                <Col md={6}><Form.Label>Half-Day Factor</Form.Label>
                  <Form.Control type="number" step="0.1" value={openForm.halfDayFactor} onChange={(e)=>setOpenForm({...openForm, halfDayFactor: e.target.value})}/>
                </Col>
                <Col md={6}><Form.Label>LOP Strategy</Form.Label>
                  <Form.Select value={openForm.lopStrategy} onChange={(e)=>setOpenForm({...openForm, lopStrategy: e.target.value})}>
                    <option value="proRate">Pro-Rate Base</option>
                    <option value="perDay">Per Day Deduction</option>
                  </Form.Select>
                </Col>
                <Col md={6}>
                  <Form.Label>Paid Statuses</Form.Label>
                  <Form.Select multiple value={openForm.paidStatuses} onChange={(e)=>setOpenForm({...openForm, paidStatuses: Array.from(e.target.selectedOptions).map(o=>o.value)})}>
                    <option value="On-Leave">On-Leave</option>
                    <option value="Present">Present</option>
                    <option value="Half-Day">Half-Day</option>
                    <option value="Absent">Absent</option>
                  </Form.Select>
                  <div className="small text-muted mt-1">Hold Ctrl/Cmd to multi-select.</div>
                </Col>
              </Row>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="secondary" onClick={()=>setOpenShow(false)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? 'Creating...' : 'Create'}</Button>
            </Modal.Footer>
          </Form>
        </Modal>

        {/* Adjust line */}
        <Modal show={showAdj} onHide={()=>setShowAdj(false)} centered size="lg">
          <Modal.Header closeButton><Modal.Title>Adjust Payroll Line</Modal.Title></Modal.Header>
          {!line ? null : (
            <Form onSubmit={saveAdj}>
              <Modal.Body>
                <Row className="g-2">
                  <Col md={4}><Form.Label>Monthly Base</Form.Label><Form.Control type="number" value={line.monthlyBase} onChange={(e)=>setLine({...line, monthlyBase: e.target.value})}/></Col>
                  <Col md={8}><Form.Label>Notes</Form.Label><Form.Control value={line.notes || ''} onChange={(e)=>setLine({...line, notes: e.target.value})}/></Col>
                </Row>
                <Row className="g-3 mt-2">
                  <Col md={6}>
                    <Card>
                      <Card.Header>Earnings</Card.Header>
                      <Card.Body>
                        {(line.earnings || []).map((it, idx)=>(
                          <Row className="g-2 align-items-center mb-2" key={idx}>
                            <Col md={4}><Form.Control placeholder="Code" value={it.code} onChange={(e)=>{ const x=[...line.earnings]; x[idx]={...x[idx], code:e.target.value}; setLine({...line, earnings:x}); }}/></Col>
                            <Col md={5}><Form.Control placeholder="Label" value={it.label} onChange={(e)=>{ const x=[...line.earnings]; x[idx]={...x[idx], label:e.target.value}; setLine({...line, earnings:x}); }}/></Col>
                            <Col md={3}><Form.Control type="number" placeholder="Amount" value={it.amount} onChange={(e)=>{ const x=[...line.earnings]; x[idx]={...x[idx], amount:e.target.value}; setLine({...line, earnings:x}); }}/></Col>
                          </Row>
                        ))}
                        <Button size="sm" onClick={()=>setLine({...line, earnings:[...(line.earnings||[]), {code:'ADJ', label:'Adjustment', amount:0}]})}>+ Add</Button>
                      </Card.Body>
                    </Card>
                  </Col>
                  <Col md={6}>
                    <Card>
                      <Card.Header>Deductions</Card.Header>
                      <Card.Body>
                        {(line.deductions || []).map((it, idx)=>(
                          <Row className="g-2 align-items-center mb-2" key={idx}>
                            <Col md={4}><Form.Control placeholder="Code" value={it.code} onChange={(e)=>{ const x=[...line.deductions]; x[idx]={...x[idx], code:e.target.value}; setLine({...line, deductions:x}); }}/></Col>
                            <Col md={5}><Form.Control placeholder="Label" value={it.label} onChange={(e)=>{ const x=[...line.deductions]; x[idx]={...x[idx], label:e.target.value}; setLine({...line, deductions:x}); }}/></Col>
                            <Col md={3}><Form.Control type="number" placeholder="Amount" value={it.amount} onChange={(e)=>{ const x=[...line.deductions]; x[idx]={...x[idx], amount:e.target.value}; setLine({...line, deductions:x}); }}/></Col>
                          </Row>
                        ))}
                        <Button size="sm" onClick={()=>setLine({...line, deductions:[...(line.deductions||[]), {code:'ADJ', label:'Adjustment', amount:0}]})}>+ Add</Button>
                      </Card.Body>
                    </Card>
                  </Col>
                </Row>
                <Alert variant="info" className="mt-3 mb-0">Gross / Net recomputed on Save.</Alert>
              </Modal.Body>
              <Modal.Footer>
                <Button variant="secondary" onClick={()=>setShowAdj(false)} disabled={busy}>Cancel</Button>
                <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save'}</Button>
              </Modal.Footer>
            </Form>
          )}
        </Modal>
      </Container>
    </ProtectedRoute>
  );
}
