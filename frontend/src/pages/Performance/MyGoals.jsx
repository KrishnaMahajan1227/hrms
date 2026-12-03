import { apiBase } from '../../api';
import { useEffect, useState } from 'react';
import { Container, Card, Table, Button, Badge, Spinner, Alert, ProgressBar } from 'react-bootstrap';
import axios from 'axios';
import ProtectedRoute from '../../components/ProtectedRoute';

const api = (p) => `${apiBase}${p}`;
const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });

export default function MyGoals() {
  const [rows, setRows] = useState([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true); setErr(''); setMsg('');
    try {
      const res = await axios.get(api('/api/performance/me/goals'), authHeaders());
      setRows(Array.isArray(res.data) ? res.data : []);
    } catch (e) { setErr(e?.response?.data?.message || 'Failed to load'); }
    finally { setLoading(false); }
  };

  useEffect(()=>{ load(); },[]);

  return (
    <ProtectedRoute roles={['Employee','Manager','HR','Admin']} modules={['PerformanceEmployee']}>
      <Container className="mt-4">
        <h3>My Goals</h3>
        {err && <Alert variant="danger">{err}</Alert>}
        {msg && <Alert variant="success">{msg}</Alert>}

        <Card>
          <Card.Body>
            {loading ? <div className="text-center py-4"><Spinner animation="border"/></div> : (
              <Table bordered responsive hover>
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Weight</th>
                    <th>Period</th>
                    <th>Status</th>
                    <th style={{width:220}}>Progress</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length ? rows.map(g => (
                    <tr key={g._id}>
                      <td>{g.title}<div className="text-muted small">{g.description}</div></td>
                      <td>{g.weight}</td>
                      <td>
                        {g.startDate ? new Date(g.startDate).toLocaleDateString() : '—'} — {g.endDate ? new Date(g.endDate).toLocaleDateString() : '—'}
                      </td>
                      <td><Badge bg={g.status === 'Active' ? 'success' : 'secondary'}>{g.status}</Badge></td>
                      <td>
                        <div className="d-flex align-items-center gap-2">
                          <ProgressBar now={Number(g.progress||0)} style={{flex:1}} />
                          <span className="small">{Number(g.progress||0)}%</span>
                        </div>
                      </td>
                    </tr>
                  )) : <tr><td colSpan="5" className="text-muted">No goals</td></tr>}
                </tbody>
              </Table>
            )}
          </Card.Body>
        </Card>
      </Container>
    </ProtectedRoute>
  );
}
