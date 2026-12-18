import { apiBase } from '../api';
// frontend/src/pages/OnboardingPage.jsx
import { useCallback, useContext, useEffect, useState } from 'react';
import { Container, Card, Table, Button, Form, Alert, Modal, Badge } from 'react-bootstrap';
import axios from 'axios';
import ProtectedRoute from '../components/ProtectedRoute';
import { AuthContext } from '../context/authContext';

const api = (p) => `${apiBase}${p}`;
const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });

const emptyTask = {
  _id: null,
  employeeId: '',
  candidateId: '',
  title: '',
  description: '',
  category: '',
  dueDate: '',
  status: 'Pending',
  assigneeUserId: '',
};

export default function OnboardingPage() {
  const { user } = useContext(AuthContext) || {};
  const role = user?.role || '';
  const isHR = ['HR','Admin'].includes(role);
  const isEmployee = role === 'Employee';

  const [rows, setRows] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [assignees, setAssignees] = useState([]);
  const [filterEmp, setFilterEmp] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [show, setShow] = useState(false);
  const [form, setForm] = useState(emptyTask);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const loadEmployees = async () => {
    try {
      const [employees, users] = await Promise.all([
        axios.get(api('/api/employees?fields=names'), authHeaders()),
        axios.get(api('/api/auth/users'), authHeaders()),
      ]);
      setEmployees(employees.data);
      setAssignees(users.data);
    } catch { /* Keep the page usable when supplemental data is unavailable. */ }
  };

  const load = useCallback(async () => {
    setErr('');
    try {
      const params = [];
      if (filterEmp) params.push(`employeeId=${encodeURIComponent(filterEmp)}`);
      if (filterStatus) params.push(`status=${encodeURIComponent(filterStatus)}`);
      const res = await axios.get(api(`/api/onboarding${params.length ? `?${params.join('&')}` : ''}`), authHeaders());
      setRows(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      setErr(e?.response?.data?.message || 'Failed to load tasks');
    }
  }, [filterEmp, filterStatus]);

  useEffect(() => { if (isHR) loadEmployees(); }, [isHR]);
  useEffect(() => { load(); }, [load]);

  const openNew = () => { setForm(emptyTask); setShow(true); };
  const openEdit = (t) => { setForm({
    _id: t._id,
    employeeId: t.employeeId?._id || '',
    candidateId: t.candidateId || '',
    title: t.title || '',
    description: t.description || '',
    category: t.category || '',
    dueDate: t.dueDate ? t.dueDate.slice(0,10) : '',
    status: t.status || 'Pending',
    assigneeUserId: t.assigneeUserId?._id || '',
  }); setShow(true); };

  const save = async () => {
    setErr(''); setMsg('');
    try {
      const { _id, ...payload } = form;
      for (const field of ['candidateId', 'assigneeUserId', 'dueDate']) {
        if (!payload[field]) payload[field] = null;
      }
      if (!payload.employeeId) return setErr('Employee is required');
      const url = _id ? api(`/api/onboarding/${_id}`) : api('/api/onboarding');
      const method = form._id ? 'put' : 'post';
      await axios[method](url, payload, authHeaders());
      setMsg('Saved');
      setShow(false);
      await load();
    } catch (e) {
      setErr(e?.response?.data?.message || 'Save failed');
    }
  };

  const remove = async (id) => {
    if (!confirm('Delete task?')) return;
    setErr(''); setMsg('');
    try {
      await axios.delete(api(`/api/onboarding/${id}`), authHeaders());
      setMsg('Deleted');
      await load();
    } catch (e) {
      setErr(e?.response?.data?.message || 'Delete failed');
    }
  };

  const setStatus = async (id, status) => {
    setErr(''); setMsg('');
    try {
      await axios.put(api(`/api/onboarding/${id}/status`), { status }, authHeaders());
      setMsg('Updated');
      await load();
    } catch (e) {
      setErr(e?.response?.data?.message || 'Update failed');
    }
  };

  const StatusBadge = ({ s }) => {
    const map = { Pending: 'warning', Done: 'success' };
    return <Badge bg={map[s] || 'secondary'}>{s}</Badge>;
  };

  return (
    <ProtectedRoute roles={['HR','Admin','Manager','Employee']} modules={['Onboarding']}>
      <Container className="mt-4">
        <h2>Onboarding</h2>
        {err && <Alert variant="danger">{err}</Alert>}
        {msg && <Alert variant="success">{msg}</Alert>}

        <Card className="mb-3">
          <Card.Header className="onboarding-toolbar d-flex justify-content-between align-items-center">
            <div className="d-flex gap-2">
              {!isEmployee && (
                <Form.Select value={filterEmp} onChange={(e)=>setFilterEmp(e.target.value)} style={{ width: 240 }}>
                  <option value="">All Employees</option>
                  {employees.map(e => <option key={e._id} value={e._id}>{e.name}</option>)}
                </Form.Select>
              )}
              <Form.Select value={filterStatus} onChange={(e)=>setFilterStatus(e.target.value)} style={{ width: 180 }}>
                <option value="">All Status</option>
                <option value="Pending">Pending</option>
                <option value="Done">Done</option>
              </Form.Select>
            </div>
            {isHR && <Button onClick={openNew}>New Task</Button>}
          </Card.Header>
          <Card.Body>
            <Table bordered responsive>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Title</th>
                  <th>Category</th>
                  <th>Due</th>
                  <th>Status</th>
                  <th>Assignee</th>
                  <th style={{ width: 220 }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.length ? rows.map(t => (
                  <tr key={t._id}>
                    <td>{t.employeeId?.name || '—'}</td>
                    <td>{t.title}</td>
                    <td>{t.category || '—'}</td>
                    <td>{t.dueDate ? new Date(t.dueDate).toLocaleDateString() : '—'}</td>
                    <td><StatusBadge s={t.status} /></td>
                    <td>{t.assigneeUserId?.name || '—'}</td>
                    <td>
                      <div className="d-flex">
                        {(isEmployee || role === 'Manager') ? (
                          <>
                            <Button size="sm" className="me-2" variant="success" onClick={()=>setStatus(t._id,'Done')} disabled={t.status==='Done'}>Mark Done</Button>
                            <Button size="sm" variant="secondary" onClick={()=>setStatus(t._id,'Pending')} disabled={t.status==='Pending'}>Mark Pending</Button>
                          </>
                        ) : (
                          <>
                            {isHR && <Button size="sm" className="me-2" onClick={()=>openEdit(t)}>Edit</Button>}
                            {isHR && <Button size="sm" variant="danger" onClick={()=>remove(t._id)}>Delete</Button>}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )) : <tr><td colSpan="7">No tasks</td></tr>}
              </tbody>
            </Table>
          </Card.Body>
        </Card>

        <Modal show={show} onHide={()=>setShow(false)} centered>
          <Modal.Header closeButton><Modal.Title>{form._id ? 'Edit Task' : 'New Task'}</Modal.Title></Modal.Header>
          <Modal.Body>
            <Form>
              <Form.Group className="mb-2">
                <Form.Label>Employee</Form.Label>
                <Form.Select value={form.employeeId} onChange={(e)=>setForm({...form, employeeId:e.target.value})} required>
                  <option value="">Select Employee</option>
                  {employees.map(e => <option key={e._id} value={e._id}>{e.name}</option>)}
                </Form.Select>
              </Form.Group>
              <Form.Group className="mb-2">
                <Form.Label>Title</Form.Label>
                <Form.Control value={form.title} onChange={(e)=>setForm({...form, title:e.target.value})} required />
              </Form.Group>
              <Form.Group className="mb-2">
                <Form.Label>Category</Form.Label>
                <Form.Control value={form.category} onChange={(e)=>setForm({...form, category:e.target.value})} />
              </Form.Group>
              <Form.Group className="mb-2">
                <Form.Label>Due Date</Form.Label>
                <Form.Control type="date" value={form.dueDate} onChange={(e)=>setForm({...form, dueDate:e.target.value})} />
              </Form.Group>
              <Form.Group className="mb-2">
                <Form.Label>Assignee (user)</Form.Label>
                <Form.Select value={form.assigneeUserId} onChange={(e)=>setForm({...form, assigneeUserId:e.target.value})}>
                  <option value="">Unassigned</option>
                  {assignees.map(a => <option key={a._id} value={a._id}>{a.name}</option>)}
                </Form.Select>
              </Form.Group>
              <Form.Group className="mb-2">
                <Form.Label>Description</Form.Label>
                <Form.Control as="textarea" rows={2} value={form.description} onChange={(e)=>setForm({...form, description:e.target.value})} />
              </Form.Group>
              <Form.Group className="mb-2">
                <Form.Label>Status</Form.Label>
                <Form.Select value={form.status} onChange={(e)=>setForm({...form, status:e.target.value})}>
                  <option value="Pending">Pending</option>
                  <option value="Done">Done</option>
                </Form.Select>
              </Form.Group>
            </Form>
          </Modal.Body>
          <Modal.Footer>
            <Button variant="secondary" onClick={()=>setShow(false)}>Cancel</Button>
            <Button onClick={save}>Save</Button>
          </Modal.Footer>
        </Modal>
      </Container>
    </ProtectedRoute>
  );
}
