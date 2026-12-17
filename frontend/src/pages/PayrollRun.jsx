import { downloadFile } from '../downloadFile';
import { apiBase } from '../api';
// src/pages/PayrollRun.jsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Container, Card, Row, Col, Button, Form, Table, Alert, Spinner, Badge } from 'react-bootstrap';
import axios from 'axios';
import ProtectedRoute from '../components/ProtectedRoute';

const api = (p) => `${apiBase}${p}`;
const token = () => localStorage.getItem('token') || '';
const authHeaders = () => ({ headers: { Authorization: `Bearer ${token()}` } });

export default function PayrollRun() {

  const [cycles, setCycles] = useState([]);
  const [cycleId, setCycleId] = useState('');
  const cycle = cycles.find(item => item._id === cycleId);
  const runId = cycle?.runId;
  const [payslips, setPayslips] = useState([]);

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // ---------- data loaders ----------
  const loadCycles = useCallback(async () => {
    setErr(''); setMsg('');
    try {
      const res = await axios.get(api('/api/payroll/cycles'), authHeaders());
      const rows = Array.isArray(res.data) ? res.data : [];
      setCycles(rows);
      setCycleId(previous => rows.some(row => row._id === previous) ? previous : (rows[0]?._id || ''));
    } catch (e) {
      setErr(e?.response?.data?.message || 'Failed to load cycles');
    }
  }, []);

  const loadPayslips = useCallback(async (rid, signal) => {
    if (!rid) return;
    setBusy(true); setErr('');
    try {
      const res = await axios.get(api(`/api/payroll/run/${rid}/payslips`), { ...authHeaders(), signal });
      setPayslips(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      if (!signal?.aborted) setErr(e?.response?.data?.message || 'Failed to load payslips');
    } finally { if (!signal?.aborted) setBusy(false); }
  }, []);

  // ---------- actions ----------
  const compute = async () => {
    if (!cycleId) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      const res = await axios.post(api(`/api/payroll/run/${cycleId}/compute`), {}, authHeaders());
      const newRun = res.data?.run || null;
      setCycles(previous => previous.map(item => item._id === cycleId ? { ...item, runId: newRun?._id } : item));
      setMsg(`Computed for cycle. Payslips: ${res.data?.count ?? 0}`);
      if (newRun?._id === runId) await loadPayslips(runId);
    } catch (e) {
      setErr(e?.response?.data?.message || 'Compute failed');
    } finally { setBusy(false); }
  };

  const exportRegister = () => {
    if (!runId) return;
    downloadFile(api(`/api/payroll/run/${runId}/export`), 'payroll-register.csv')
      .catch(() => setErr('Could not download the payroll register'));
  };

  // ---------- effects ----------
  useEffect(() => { loadCycles(); }, [loadCycles]);
  useEffect(() => {
    setPayslips([]);
    const controller = new AbortController();
    loadPayslips(runId, controller.signal);
    return () => controller.abort();
  }, [runId, loadPayslips]);

  // ---------- totals ----------
  const totals = useMemo(() => {
    const sum = (fn) => payslips.reduce((a, r) => a + fn(r), 0);
    return {
      gross: sum(r => Number(r.earnings?.gross || 0)),
      net:   sum(r => Number(r.netPay || 0)),
      ded:   sum(r => Number(r.deductions?.total || 0)),
    };
  }, [payslips]);

  const monthLabel = (m) => new Date(2000, (m || 1) - 1, 1).toLocaleString(undefined, { month: 'long' });

  return (
    <ProtectedRoute duties={['Payroll specialist']} roles={['Admin','HR']}>
      <Container className="mt-4">
        <div className="d-flex justify-content-between align-items-center mb-3">
          <h3 className="mb-0">Payroll — Run & Payslips</h3>
          {cycle && <Badge bg={cycle.status === 'Closed' ? 'secondary' : 'info'}>{cycle.status}</Badge>}
        </div>

        {err && <Alert variant="danger">{err}</Alert>}
        {msg && <Alert variant="success">{msg}</Alert>}

        <Card className="mb-3 payroll-actions">
          <Card.Body>
            <Row className="g-2 align-items-end">
              <Col md={6}>
                <Form.Label>Payroll Cycle</Form.Label>
                <Form.Select
                  value={cycleId}
                  onChange={(e)=>setCycleId(e.target.value)}
                  disabled={busy || !cycles.length}
                >
                  {!cycles.length && <option value="">No cycles</option>}
                  {cycles.map(c => (
                    <option key={c._id} value={c._id}>
                      {monthLabel(c.month)} {c.year} — {c.status}
                    </option>
                  ))}
                </Form.Select>
              </Col>
              <Col md={6}>
                <div className="d-flex gap-2 flex-wrap">
                  <Button
                    variant="primary"
                    onClick={compute}
                    disabled={busy || !cycle || cycle.status !== 'Closed'}
                    title={cycle?.status !== 'Closed' ? 'Close the cycle before computing' : 'Compute payroll'}
                  >
                    Compute
                  </Button>
                  <Button
                    variant="outline-secondary"
                    onClick={()=>loadPayslips(runId)}
                    disabled={busy || !runId}
                  >
                    Refresh
                  </Button>
                  <Button
                    variant="warning"
                    onClick={exportRegister}
                    disabled={busy || !runId}
                  >
                    Export Register CSV
                  </Button>
                </div>
              </Col>
            </Row>
          </Card.Body>
        </Card>

        <Card>
          <Card.Header className="d-flex justify-content-between align-items-center">
            <span>
              Payslips {cycle ? `(${monthLabel(cycle.month)} ${cycle.year})` : ''}
            </span>
            <div className="small text-muted">
              Gross: <strong>₹ {totals.gross.toFixed(2)}</strong> • Deductions: <strong>₹ {totals.ded.toFixed(2)}</strong> • Net: <strong>₹ {totals.net.toFixed(2)}</strong>
            </div>
          </Card.Header>
          <Card.Body>
            {busy && !payslips.length ? (
              <div className="text-center py-5"><Spinner animation="border" /></div>
            ) : (
              <Table bordered responsive hover>
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Days (Work / Pay / LOP)</th>
                    <th>OT (h)</th>
                    <th>Earnings (Basic / HRA / Sp / Allw / OT / Gross)</th>
                    <th>Deductions (PF / ESI / PT / TDS / Tot)</th>
                    <th>Net</th>
                    <th>Slip</th>
                  </tr>
                </thead>
                <tbody>
                  {payslips.length ? payslips.map(p => (
                    <tr key={p._id}>
                      <td>
                        <div className="fw-semibold">{p.meta?.employeeName || p.employeeId?.name || '—'}</div>
                        <div className="small text-muted">
                          {(p.meta?.designation || '')}{p.meta?.designation && ' • '}{p.meta?.department || ''}
                        </div>
                      </td>
                      <td>{p.workingDays} / {p.payableDays} / {p.lopDays}</td>
                      <td>{p.otHours}</td>
                      <td>
                        {p.earnings?.basic} / {p.earnings?.hra} / {p.earnings?.special} / {p.earnings?.allowances} / {p.earnings?.overtime} / <b>{p.earnings?.gross}</b>
                      </td>
                      <td>
                        {p.deductions?.pf} / {p.deductions?.esi} / {p.deductions?.pt} / {p.deductions?.tds} / <b>{p.deductions?.total}</b>
                      </td>
                      <td><b>₹ {Number(p.netPay || 0).toFixed(2)}</b></td>
                      <td>
                        <Button
                          size="sm"
                          onClick={() => {
                            downloadFile(api(`/api/payroll/payslips/${p._id}/pdf`), 'payslip.pdf')
                              .catch(() => setErr('Could not download the payslip'));
                          }}
                        >
                          PDF
                        </Button>
                      </td>
                    </tr>
                  )) : (
                    <tr><td colSpan="7" className="text-muted">No payslips. Click Compute to generate.</td></tr>
                  )}
                </tbody>
              </Table>
            )}
          </Card.Body>
        </Card>
      </Container>
    </ProtectedRoute>
  );
}
