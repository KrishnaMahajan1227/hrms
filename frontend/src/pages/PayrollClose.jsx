import { downloadFile } from '../downloadFile';
import { apiBase } from '../api';
// src/pages/PayrollClose.jsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Container, Card, Row, Col, Button, Form, Table, Alert, Spinner, Badge } from 'react-bootstrap';
import axios from 'axios';
import ProtectedRoute from '../components/ProtectedRoute';

const api = (p) => `${apiBase}${p}`;
const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });

export default function PayrollClose() {

  const today = new Date();
  const [month, setMonth] = useState(today.getMonth() + 1);
  const [year, setYear] = useState(today.getFullYear());
  const [cycle, setCycle] = useState(null);
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const openCycle = async () => {
    setBusy(true); setError(''); setMsg('');
    try {
      const res = await axios.post(api('/api/payroll/cycles/open'), { month, year }, authHeaders());
      setCycle(res.data.cycle);
      setMsg('Cycle opened/loaded');
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to open cycle');
    } finally { setBusy(false); }
  };

  const cycleId = cycle?._id;
  const loadSummary = useCallback(async () => {
    if (!cycleId) return;
    setBusy(true); setError(''); setMsg('');
    try {
      const res = await axios.get(api(`/api/payroll/cycles/${cycleId}/summary`), authHeaders());
      setRows(res.data?.rows || []);
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to load summary');
    } finally { setBusy(false); }
  }, [cycleId]);

  const closeCycle = async () => {
    if (!cycle?._id) return;
    if (!confirm('Close cycle? You can still view/export but data will be snapshot.')) return;
    setBusy(true); setError(''); setMsg('');
    try {
      const res = await axios.post(api(`/api/payroll/cycles/${cycle._id}/close`), {}, authHeaders());
      setCycle(res.data?.cycle || cycle);
      setMsg(`Cycle closed. Snapshots: ${res.data?.count ?? 0}`);
    } catch (e) {
      setError(e?.response?.data?.message || 'Close failed');
    } finally { setBusy(false); }
  };

  const exportCSV = () => {
    if (!cycle?._id) return;
    downloadFile(api(`/api/payroll/cycles/${cycle._id}/export`), 'payroll.csv').catch(() => setError('Could not download payroll CSV'));
  };

  useEffect(() => { loadSummary(); }, [loadSummary]);

  const totals = useMemo(() => {
    const sum = (key) => rows.reduce((a, r) => a + Number(r[key] || 0), 0);
    return {
      workingDays: sum('workingDays'),
      presentDays: sum('presentDays'),
      halfDays: sum('halfDays'),
      leaveDays: sum('leaveDays'),
      lopDays: sum('lopDays'),
      otHours: +sum('otHours').toFixed(2),
      payableDays: sum('payableDays'),
    };
  }, [rows]);

  return (
    <ProtectedRoute duties={['Payroll specialist']} roles={['Admin','HR']}>
      <Container className="mt-4">
        <div className="d-flex justify-content-between align-items-center mb-3">
          <h3>Payroll – Attendance Close</h3>
          <div className="text-muted small">Month Close → Export for Payroll</div>
        </div>

        {error && <Alert variant="danger">{error}</Alert>}
        {msg && <Alert variant="success">{msg}</Alert>}

        <Card className="mb-3 payroll-actions">
          <Card.Body>
            <Row className="g-2 align-items-end">
              <Col xs={6} md={3}>
                <Form.Label>Month</Form.Label>
                <Form.Select value={month} onChange={(e) => { setMonth(Number(e.target.value)); setCycle(null); setRows([]); }} disabled={busy}>
                  {Array.from({length:12},(_,i)=>i+1).map(m=><option key={m} value={m}>{new Date(2000,m-1,1).toLocaleString(undefined,{month:'long'})}</option>)}
                </Form.Select>
              </Col>
              <Col xs={6} md={3}>
                <Form.Label>Year</Form.Label>
                <Form.Control type="number" value={year} onChange={(e) => { setYear(Number(e.target.value)); setCycle(null); setRows([]); }} disabled={busy}/>
              </Col>
              <Col md={6}>
                {!cycle ? (
                  <Button onClick={openCycle} disabled={busy}>Open Month</Button>
                ) : (
                  <div className="d-flex gap-2 flex-wrap">
                    <Badge bg={cycle.status === 'Closed' ? 'secondary' : 'info'} className="align-self-center">
                      {new Date(cycle.createdAt || Date.now()).toLocaleDateString()} • {cycle.status}
                    </Badge>
                    <Button variant="outline-primary" onClick={loadSummary} disabled={busy}>Refresh Summary</Button>
                    {cycle.status !== 'Closed' && <Button variant="success" onClick={closeCycle} disabled={busy}>Close Cycle</Button>}
                    {cycle.status === 'Closed' && <Button variant="warning" onClick={exportCSV} disabled={busy}>Export CSV</Button>}
                  </div>
                )}
              </Col>
            </Row>
          </Card.Body>
        </Card>

        <Card>
          <Card.Header className="d-flex justify-content-between align-items-center">
            <span>Summary {cycle ? `(${new Date(2000, (cycle.month||1)-1, 1).toLocaleString(undefined,{month:'long'})} ${cycle.year})` : ''}</span>
            <div className="small text-muted">
              Totals → Work: <strong>{totals.workingDays}</strong> • Payable: <strong>{totals.payableDays}</strong> • OT: <strong>{totals.otHours}</strong>h
            </div>
          </Card.Header>
          <Card.Body>
            {!cycle ? (
              <div className="text-muted">Open a cycle to view summary.</div>
            ) : (
              <>
                {busy ? (
                  <div className="text-center py-5"><Spinner animation="border" /></div>
                ) : (
                  <Table bordered responsive hover>
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Working</th>
                        <th>Present</th>
                        <th>Half</th>
                        <th>Leave</th>
                        <th>LOP</th>
                        <th>Payable</th>
                        <th>OT (h)</th>
                        <th>Late</th>
                        <th>EarlyOut</th>
                        <th>Absents</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.length ? rows.map(r => (
                        <tr key={r.employeeId}>
                          <td>{r.name}</td>
                          <td>{r.workingDays}</td>
                          <td>{r.presentDays}</td>
                          <td>{r.halfDays}</td>
                          <td>{r.leaveDays}</td>
                          <td>{r.lopDays}</td>
                          <td>{r.payableDays}</td>
                          <td>{r.otHours}</td>
                          <td>{r.lateCount}</td>
                          <td>{r.earlyOutCount}</td>
                          <td>{r.absents}</td>
                        </tr>
                      )) : (
                        <tr><td colSpan="11">No data yet. Click <em>Refresh Summary</em>.</td></tr>
                      )}
                    </tbody>
                  </Table>
                )}
              </>
            )}
          </Card.Body>
        </Card>
      </Container>
    </ProtectedRoute>
  );
}
