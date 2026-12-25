import { apiBase } from '../api';
// frontend/src/pages/OnboardingPage.jsx
import { useCallback, useContext, useEffect, useState } from 'react';
import { Container, Button, Form, Alert, Modal, Badge, ProgressBar } from 'react-bootstrap';
import axios from 'axios';
import ProtectedRoute from '../components/ProtectedRoute';
import { AuthContext } from '../context/authContext';
import '../styles/hiring.css';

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
      const res = await axios.get(api(`/api/onboarding${params.length ? `?${params.join('&')}` : ''}`), authHeaders());
      setRows(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      setErr(e?.response?.data?.message || 'Failed to load tasks');
    }
  }, [filterEmp]);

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
    dueDate: t.dueDate ? new Date(t.dueDate).toLocaleDateString('en-CA') : '',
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

  const today = new Date().toLocaleDateString('en-CA');
  const overdue = (t) => t.status !== 'Done' && t.dueDate && new Date(t.dueDate).toLocaleDateString('en-CA') < today;
  const groups = Object.values(rows.reduce((map, t) => {
    const key = t.employeeId?._id || 'none';
    map[key] ||= { key, name: t.employeeId?.name || 'Unknown employee', tasks: [] };
    map[key].tasks.push(t);
    return map;
  }, {}));
  const visible = groups
    .map((g) => ({ ...g, done: g.tasks.filter((t) => t.status === 'Done').length,
      shown: g.tasks.filter((t) => !filterStatus || t.status === filterStatus) }))
    .filter((g) => g.shown.length);

  return (
    <ProtectedRoute roles={['HR','Admin','Manager','Employee']} modules={['Onboarding']}>
      <Container className="mt-4">
        <div className="hire-head">
          <div>
            <h1>Onboarding</h1>
            <p>{isEmployee ? 'Tick each task as you finish it.' : 'Progress for every new joiner. Tasks are created automatically when a candidate is hired.'}</p>
          </div>
          {isHR && <Button onClick={openNew}>New task</Button>}
        </div>
        {err && <Alert variant="danger">{err}</Alert>}
        {msg && <Alert variant="success">{msg}</Alert>}

        <div className="hire-actions mb-3">
          {!isEmployee && (
            <Form.Select aria-label="Employee" value={filterEmp} onChange={(e)=>setFilterEmp(e.target.value)} style={{ maxWidth: 260 }}>
              <option value="">All employees</option>
              {employees.map(e => <option key={e._id} value={e._id}>{e.name}</option>)}
            </Form.Select>
          )}
          <Form.Select aria-label="Status" value={filterStatus} onChange={(e)=>setFilterStatus(e.target.value)} style={{ maxWidth: 180 }}>
            <option value="">All tasks</option>
            <option value="Pending">Pending only</option>
            <option value="Done">Done only</option>
          </Form.Select>
        </div>

        {!visible.length && <div className="hire-card">No onboarding tasks to show.</div>}
        {visible.map((g) => (
          <section className="hire-card" key={g.key}>
            <div className="hire-row">
              <h2>{g.name}{g.done === g.tasks.length && <Badge bg="success">Complete</Badge>}</h2>
              <span className="hire-muted">{g.done} of {g.tasks.length} done</span>
            </div>
            <ProgressBar className="my-2" variant="success" now={(g.done / g.tasks.length) * 100} style={{ height: 8 }} aria-label={`${g.name} onboarding progress`} />
            {g.shown.map((t) => (
              <div className="hire-row hire-section mt-2 pt-2" key={t._id}>
                <Form.Check type="checkbox" id={`task-${t._id}`} checked={t.status === 'Done'}
                  onChange={() => setStatus(t._id, t.status === 'Done' ? 'Pending' : 'Done')}
                  label={<span>
                    <strong>{t.title}</strong> {overdue(t) && <Badge bg="danger">Overdue</Badge>}
                    <span className="d-block hire-muted">
                      {[t.category, t.dueDate && `Due ${new Date(t.dueDate).toLocaleDateString()}`, t.assigneeUserId?.name, t.description].filter(Boolean).join(' · ')}
                    </span>
                  </span>} />
                {isHR && <div className="hire-actions">
                  <Button size="sm" variant="outline-secondary" onClick={()=>openEdit(t)}>Edit</Button>
                  <Button size="sm" variant="outline-danger" onClick={()=>remove(t._id)}>Delete</Button>
                </div>}
              </div>
            ))}
          </section>
        ))}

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
