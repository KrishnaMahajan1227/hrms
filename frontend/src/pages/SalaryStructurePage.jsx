import { localDay } from '../localDate.mjs';
import { apiBase } from '../api';
// src/pages/SalaryStructurePage.jsx
import { useEffect, useState } from 'react';
import { Container, Card, Row, Col, Button, Form, Table, Alert, Spinner } from 'react-bootstrap';
import axios from 'axios';
import ProtectedRoute from '../components/ProtectedRoute';

const api = (p) => `${apiBase}${p}`;
const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });

export default function SalaryStructurePage() {

  const [employees, setEmployees] = useState([]);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const [form, setForm] = useState({
    employeeId: '',
    effectiveFrom: '',
    basicMonthly: '',
    hraMonthly: '',
    specialMonthly: '',
    otRatePerHour: '',
    pfEligible: false,
    esiEligible: false,
    ptState: '',
    bank: { accountNumber: '', ifsc: '', bankName: '' },
    allowances: [{ name: 'Allowance', amountMonthly: 0 }],
  });

  const load = async () => {
    setErr('');
    try {
      const [emps, structs] = await Promise.all([
        axios.get(api('/api/employees?fields=names'), authHeaders()),
        axios.get(api('/api/payroll/salary-structures'), authHeaders()),
      ]);
      setEmployees(Array.isArray(emps.data) ? emps.data : []);
      setRows(Array.isArray(structs.data) ? structs.data : []);
    } catch (e) {
      setErr(e?.response?.data?.message || 'Failed to load salary structures');
    } finally { setLoading(false); }
  };

  useEffect(()=>{ load(); }, []);

  const addAllowance = () => setForm(f => ({ ...f, allowances: [...f.allowances, { name: '', amountMonthly: 0 }] }));
  const remAllowance = (i) => setForm(f => ({ ...f, allowances: f.allowances.filter((_, idx) => idx !== i) }));

  const save = async (e) => {
    e.preventDefault();
    setErr(''); setMsg('');
    try {
      const payload = {
        ...form,
        effectiveFrom: form.effectiveFrom || localDay(new Date()),
        basicMonthly: Number(form.basicMonthly || 0),
        hraMonthly: Number(form.hraMonthly || 0),
        specialMonthly: Number(form.specialMonthly || 0),
        otRatePerHour: Number(form.otRatePerHour || 0),
        allowances: (form.allowances || []).map(a => ({ name: a.name, amountMonthly: Number(a.amountMonthly || 0) })),
      };
      await axios.post(api('/api/payroll/salary-structures'), payload, authHeaders());
      setMsg('Salary structure saved');
      setForm({
        employeeId: '',
        effectiveFrom: '',
        basicMonthly: '',
        hraMonthly: '',
        specialMonthly: '',
        otRatePerHour: '',
        pfEligible: false,
        esiEligible: false,
        ptState: '',
        bank: { accountNumber: '', ifsc: '', bankName: '' },
        allowances: [{ name: 'Allowance', amountMonthly: 0 }],
      });
      await load();
    } catch (e) {
      setErr(e?.response?.data?.message || 'Save failed');
    }
  };

  return (
    <ProtectedRoute duties={['Payroll specialist']} roles={['Admin','HR']}>
      <Container className="mt-4">
        <div className="d-flex justify-content-between align-items-center mb-3">
          <h3>Salary Structures</h3>
        </div>

        {err && <Alert variant="danger">{err}</Alert>}
        {msg && <Alert variant="success">{msg}</Alert>}

        <Card className="mb-3">
          <Card.Header>Latest Structures</Card.Header>
          <Card.Body>
            {loading ? <div className="text-center py-4"><Spinner animation="border" /></div> : (
              <Table bordered responsive hover>
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Effective From</th>
                    <th>Basic</th>
                    <th>HRA</th>
                    <th>Special</th>
                    <th>Allowances</th>
                    <th>PF</th>
                    <th>ESI</th>
                    <th>OT/hr</th>
                    <th>PT State</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length ? rows.map(r => (
                    <tr key={r._id}>
                      <td>{r.employeeId?.name || '—'}</td>
                      <td>{r.effectiveFrom ? new Date(r.effectiveFrom).toLocaleDateString() : '—'}</td>
                      <td>{r.basicMonthly}</td>
                      <td>{r.hraMonthly}</td>
                      <td>{r.specialMonthly}</td>
                      <td>{Array.isArray(r.allowances) ? r.allowances.reduce((a,x)=>a+Number(x.amountMonthly||0),0) : 0}</td>
                      <td>{r.pfEligible ? 'Yes' : 'No'}</td>
                      <td>{r.esiEligible ? 'Yes' : 'No'}</td>
                      <td>{r.otRatePerHour || 0}</td>
                      <td>{r.ptState || ''}</td>
                    </tr>
                  )) : (
                    <tr><td colSpan="10">No rows</td></tr>
                  )}
                </tbody>
              </Table>
            )}
          </Card.Body>
        </Card>

        <Card>
          <Card.Header>Create / Update</Card.Header>
          <Card.Body>
            <Form onSubmit={save}>
              <Row className="g-2">
                <Col md={4}>
                  <Form.Label>Employee</Form.Label>
                  <Form.Select value={form.employeeId} onChange={(e)=>setForm({...form, employeeId: e.target.value})} required>
                    <option value="">Select</option>
                    {employees.map(e => <option key={e._id} value={e._id}>{e.name} — {e.email}</option>)}
                  </Form.Select>
                </Col>
                <Col md={3}>
                  <Form.Label>Effective From</Form.Label>
                  <Form.Control type="date" value={form.effectiveFrom} onChange={(e)=>setForm({...form, effectiveFrom: e.target.value})} required />
                </Col>
                <Col md={2}>
                  <Form.Label>PT State</Form.Label>
                  <Form.Control value={form.ptState} onChange={(e)=>setForm({...form, ptState: e.target.value})} placeholder="e.g. MH" />
                </Col>
                <Col md={3}>
                  <Form.Label>OT Rate / hour</Form.Label>
                  <Form.Control type="number" step="0.01" value={form.otRatePerHour} onChange={(e)=>setForm({...form, otRatePerHour: e.target.value})} />
                </Col>
              </Row>

              <Row className="g-2 mt-2">
                <Col md={3}><Form.Label>Basic / mo</Form.Label><Form.Control type="number" step="0.01" value={form.basicMonthly} onChange={(e)=>setForm({...form, basicMonthly: e.target.value})} required /></Col>
                <Col md={3}><Form.Label>HRA / mo</Form.Label><Form.Control type="number" step="0.01" value={form.hraMonthly} onChange={(e)=>setForm({...form, hraMonthly: e.target.value})} /></Col>
                <Col md={3}><Form.Label>Special / mo</Form.Label><Form.Control type="number" step="0.01" value={form.specialMonthly} onChange={(e)=>setForm({...form, specialMonthly: e.target.value})} /></Col>
                <Col md={3} className="pt-4">
                  <Form.Check type="checkbox" label="PF Eligible" checked={form.pfEligible} onChange={(e)=>setForm({...form, pfEligible: e.target.checked})} />
                  <Form.Check type="checkbox" label="ESI Eligible" checked={form.esiEligible} onChange={(e)=>setForm({...form, esiEligible: e.target.checked})} />
                </Col>
              </Row>

              <div className="mt-3">
                <h6>Allowances</h6>
                {form.allowances.map((a, i) => (
                  <Row className="g-2 align-items-end mb-2" key={i}>
                    <Col md={5}><Form.Control placeholder="Name" value={a.name} onChange={(e)=>setForm({...form, allowances: form.allowances.map((x,idx)=> idx===i? {...x, name: e.target.value}: x)})} /></Col>
                    <Col md={5}><Form.Control type="number" step="0.01" placeholder="Amount / mo" value={a.amountMonthly} onChange={(e)=>setForm({...form, allowances: form.allowances.map((x,idx)=> idx===i? {...x, amountMonthly: e.target.value}: x)})} /></Col>
                    <Col md={2}><Button variant="outline-danger" onClick={()=>remAllowance(i)} disabled={form.allowances.length<=1}>Remove</Button></Col>
                  </Row>
                ))}
                <Button size="sm" variant="outline-secondary" onClick={addAllowance}>+ Add Allowance</Button>
              </div>

              <div className="mt-3">
                <h6>Bank</h6>
                <Row className="g-2">
                  <Col md={4}><Form.Control placeholder="Account Number" value={form.bank.accountNumber} onChange={(e)=>setForm({...form, bank: {...form.bank, accountNumber: e.target.value}})} /></Col>
                  <Col md={4}><Form.Control placeholder="IFSC" value={form.bank.ifsc} onChange={(e)=>setForm({...form, bank: {...form.bank, ifsc: e.target.value}})} /></Col>
                  <Col md={4}><Form.Control placeholder="Bank Name" value={form.bank.bankName} onChange={(e)=>setForm({...form, bank: {...form.bank, bankName: e.target.value}})} /></Col>
                </Row>
              </div>

              <div className="mt-3 d-flex justify-content-end">
                <Button type="submit">Save</Button>
              </div>
            </Form>
          </Card.Body>
        </Card>
      </Container>
    </ProtectedRoute>
  );
}
