import { downloadFile } from '../downloadFile';
import { apiBase } from '../api';
import { useEffect, useState } from 'react';
import { Container, Card, Table, Button, Alert, Spinner, Badge } from 'react-bootstrap';
import useQuietRefresh from '../components/useQuietRefresh';
import axios from 'axios';
import ProtectedRoute from '../components/ProtectedRoute';

const api = (p) => `${apiBase}${p}`;
const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });

export default function EmployeePayslips() {

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const load = async () => {
    setErr('');
    try {
      const res = await axios.get(api('/api/payroll/my'), authHeaders());
      setRows(Array.isArray(res.data) ? res.data : []);
    } catch (e) { setErr(e?.response?.data?.message || 'Failed'); }
    finally { setLoading(false); }
  };

  useQuietRefresh(load,!loading);

  const exportMineCSV = async (cycleId) => {
    await downloadFile(api(`/api/payroll/cycles/${cycleId}/export?mine=true`), `payslip_${cycleId}.csv`);
  };
  const exportMinePDF = async (cycleId) => {
    await downloadFile(api(`/api/payroll/cycles/${cycleId}/export-pdf?mine=true`), `payslip_${cycleId}.pdf`);
  };

  useEffect(()=>{ load(); }, []);

  return (
    <ProtectedRoute roles={['Employee','HR','Manager','Admin']} modules={[]}>
      <Container className="mt-4">
        <h3>My Payslips</h3>
        {err && <Alert variant="danger">{err}</Alert>}

        <Card>
          <Card.Body>
            {loading ? <div className="text-center py-4"><Spinner animation="border"/></div> : (
              <Table bordered responsive hover>
                <thead>
                  <tr>
                    <th>Month</th>
                    <th>Status</th>
                    <th>Gross</th>
                    <th>Deductions</th>
                    <th>Net</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length ? rows.map(r => (
                    <tr key={r._id}>
                      <td>{r.cycleId?.month}/{r.cycleId?.year}</td>
                      <td><Badge bg={r.cycleId?.status === 'Closed' ? 'success' : 'warning'}>{r.cycleId?.status}</Badge></td>
                      <td>{r.gross}</td>
                      <td>{r.totalDeductions}</td>
                      <td className="fw-semibold">{r.net}</td>
                      <td className="d-flex gap-2">
                        <Button size="sm" variant="outline-secondary" onClick={() => exportMineCSV(r.cycleId._id).catch(() => setErr('Could not download the CSV'))}>CSV</Button>
                        <Button size="sm" variant="outline-secondary" onClick={() => (r.payslipId
                          ? downloadFile(api(`/api/payroll/payslips/${r.payslipId}/pdf`), 'payslip.pdf')
                          : exportMinePDF(r.cycleId._id)).catch(() => setErr('Could not download the PDF'))}>PDF</Button>
                      </td>
                    </tr>
                  )) : (
                    <tr><td colSpan="6">No payslips</td></tr>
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
