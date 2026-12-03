import { apiBase } from '../api';
// frontend/src/pages/JobsPage.jsx
import { useCallback, useContext, useEffect, useState } from 'react';
import { Container, Card, Table, Button, Modal, Form, Alert, Badge } from 'react-bootstrap';
import axios from 'axios';
import ProtectedRoute from '../components/ProtectedRoute';
import { AuthContext } from '../context/authContext';

const api = (p) => `${apiBase}${p}`;
const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });

const emptyJob = {
  _id: null,
  title: '',
  code: '',
  description: '',
  requirements: '',
  employmentType: 'Full-Time',
  status: 'Draft',
  departmentId: '',
  designationId: '',
  locationId: '',
};

export default function JobsPage() {
  const { user } = useContext(AuthContext) || {};
  const role = user?.role || '';
  const canEdit = ['HR', 'Admin'].includes(role) || user?.duty === 'Recruiter';

  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState('');     // status filter
  const [show, setShow] = useState(false);
  const [form, setForm] = useState(emptyJob);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    setErr('');
    try {
      const q = filter ? `?status=${encodeURIComponent(filter)}` : '';
      const res = await axios.get(api(`/api/jobs${q}`), authHeaders());
      setRows(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      setErr(e?.response?.data?.message || 'Failed to load jobs');
    }
  }, [filter]);

  useEffect(() => { load(); }, [load]);

  const openNew = () => { setForm(emptyJob); setShow(true); };
  const openEdit = (j) => { setForm({ ...emptyJob, ...j }); setShow(true); };

const save = async () => {
  setLoading(true); setErr(''); setMsg('');
  try {
    const method = form._id ? 'put' : 'post';
    const url = form._id ? api(`/api/jobs/${form._id}`) : api('/api/jobs');

    // clone & strip empty optional IDs
    const body = { ...form };
    ['departmentId','designationId','locationId'].forEach(k => {
      if (!body[k]) delete body[k];          // remove if '', null, undefined
    });
    if (!body._id) delete body._id;          // avoid sending null

    await axios[method](url, body, authHeaders());
    setMsg('Saved');
    setShow(false);
    await load();
  } catch (e) {
    setErr(e?.response?.data?.message || 'Save failed');
  } finally { setLoading(false); }
};

  const remove = async (id) => {
    if (!confirm('Delete job?')) return;
    setErr(''); setMsg('');
    try {
      await axios.delete(api(`/api/jobs/${id}`), authHeaders());
      setMsg('Deleted');
      await load();
    } catch (e) {
      setErr(e?.response?.data?.message || 'Delete failed');
    }
  };

  const Status = ({ s }) => {
    const map = { Draft: 'secondary', Open: 'success', Closed: 'dark' };
    return <Badge bg={map[s] || 'secondary'}>{s}</Badge>;
  };

  return (
    <ProtectedRoute duties={['Recruiter']} roles={['HR','Admin','Manager']} modules={['Recruitment']}>
      <Container className="mt-4">
        <div className="d-flex flex-wrap gap-2 justify-content-between align-items-center mb-3">
          <h2 className="mb-0">Jobs</h2>
          {user?.tenantId && <a href={'/apply?company=' + encodeURIComponent(user.tenantId)}>Public careers page</a>}
        </div>
        {err && <Alert variant="danger">{err}</Alert>}
        {msg && <Alert variant="success">{msg}</Alert>}

        <Card className="mb-3">
          <Card.Header className="d-flex justify-content-between align-items-center">
            <div>
              <Form.Select value={filter} onChange={(e)=>setFilter(e.target.value)} style={{ width: 200, display: 'inline-block' }}>
                <option value="">All Status</option>
                <option value="Draft">Draft</option>
                <option value="Open">Open</option>
                <option value="Closed">Closed</option>
              </Form.Select>
            </div>
            {canEdit && <Button onClick={openNew}>New Job</Button>}
          </Card.Header>
          <Card.Body>
            <Table bordered responsive>
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Code</th>
                  <th>Employment</th>
                  <th>Status</th>
                  <th>Created</th>
                  {canEdit && <th style={{ width: 180 }}>Action</th>}
                </tr>
              </thead>
              <tbody>
                {rows.length ? rows.map(j => (
                  <tr key={j._id}>
                    <td>{j.title}</td>
                    <td>{j.code || '—'}</td>
                    <td>{j.employmentType}</td>
                    <td><Status s={j.status} /></td>
                    <td>{new Date(j.createdAt).toLocaleDateString()}</td>
                    {canEdit && (
                      <td>
                        <Button size="sm" className="me-2" onClick={()=>openEdit(j)}>Edit</Button>
                        <Button size="sm" variant="danger" onClick={()=>remove(j._id)}>Delete</Button>
                      </td>
                    )}
                  </tr>
                )) : <tr><td colSpan={canEdit?6:5}>No jobs</td></tr>}
              </tbody>
            </Table>
          </Card.Body>
        </Card>

        <Modal show={show} onHide={()=>setShow(false)} centered>
          <Modal.Header closeButton><Modal.Title>{form._id ? 'Edit Job' : 'New Job'}</Modal.Title></Modal.Header>
          <Modal.Body>
            <Form>
              <Form.Group className="mb-2">
                <Form.Label>Title</Form.Label>
                <Form.Control value={form.title} onChange={(e)=>setForm({...form, title:e.target.value})} required />
              </Form.Group>
              <Form.Group className="mb-2">
                <Form.Label>Code</Form.Label>
                <Form.Control value={form.code} onChange={(e)=>setForm({...form, code:e.target.value})} />
              </Form.Group>
              <Form.Group className="mb-2">
                <Form.Label>Employment Type</Form.Label>
                <Form.Select value={form.employmentType} onChange={(e)=>setForm({...form, employmentType:e.target.value})}>
                  {['Full-Time','Part-Time','Contract','Intern','Temporary'].map(t=><option key={t} value={t}>{t}</option>)}
                </Form.Select>
              </Form.Group>
              <Form.Group className="mb-2">
                <Form.Label>Status</Form.Label>
                <Form.Select value={form.status} onChange={(e)=>setForm({...form, status:e.target.value})}>
                  {['Draft','Open','Closed'].map(s=><option key={s} value={s}>{s}</option>)}
                </Form.Select>
              </Form.Group>
              <Form.Group className="mb-2">
                <Form.Label>Description</Form.Label>
                <Form.Control as="textarea" rows={2} value={form.description} onChange={(e)=>setForm({...form, description:e.target.value})} />
              </Form.Group>
              <Form.Group className="mb-2">
                <Form.Label>Requirements</Form.Label>
                <Form.Control as="textarea" rows={2} value={form.requirements} onChange={(e)=>setForm({...form, requirements:e.target.value})} />
              </Form.Group>
            </Form>
          </Modal.Body>
          <Modal.Footer>
            <Button variant="secondary" onClick={()=>setShow(false)}>Cancel</Button>
            <Button onClick={save} disabled={loading}>{loading ? 'Saving…' : 'Save'}</Button>
          </Modal.Footer>
        </Modal>
      </Container>
    </ProtectedRoute>
  );
}
