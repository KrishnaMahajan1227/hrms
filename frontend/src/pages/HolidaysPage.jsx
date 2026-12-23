import { localDay } from '../localDate.mjs';
import { apiBase } from '../api';
// frontend/src/pages/HolidaysPage.jsx
import { useCallback, useEffect, useState, useContext } from 'react';
import { Container, Card, Table, Button, Modal, Form, Alert, Row, Col, Badge } from 'react-bootstrap';
import axios from 'axios';
import ProtectedRoute from '../components/ProtectedRoute';
import { AuthContext } from '../context/authContext';
import IndianCalendar from '../components/IndianCalendar';

const api = (p) => `${apiBase}${p}`;
const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });

export default function HolidaysPage() {
  const { user } = useContext(AuthContext) || {};
  const role = user?.role || '';
  const isAdminOrHR = role === 'Admin' || role === 'HR';

  const [rows, setRows] = useState([]);
  const [locations, setLocations] = useState([]);
  const [filter, setFilter] = useState({ from: '', to: '', location: '' });
  const canListLocations = isAdminOrHR && user.modules?.includes('OrgStructure');
  const displayRows = rows.filter(h=>!filter.location||!h.location||h.location===filter.location);
  const availableLocations = [...new Set([...locations.map(l=>l.name), ...rows.map(r=>r.location),filter.location].filter(Boolean))].sort();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [calendar, setCalendar] = useState(false);


  const [show, setShow] = useState(false);
  const [editId, setEditId] = useState(null);
  const [form, setForm] = useState({ name: '', date: '', location: '', isOptional: false });

  const load = useCallback(async () => {
    setError('');
    try {
      const q = [];
      if (filter.from && filter.to && filter.to<filter.from) {
        setError('Choose an end date on or after the start date.');return;
      }
      if (filter.from) q.push(`from=${filter.from}`);
      if (filter.to) q.push(`to=${filter.to}`);

      const res = await axios.get(api(`/api/holidays${q.length ? `?${q.join('&')}` : ''}`), authHeaders());
      setRows(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to load holidays');
    }
  }, [filter.from, filter.to]);

  const loadLocations = async () => {
    try {
      const res = await axios.get(api('/api/org-structure/locations'), authHeaders());
      setLocations(Array.isArray(res.data) ? res.data : []);
    } catch { /* Keep the page usable when supplemental data is unavailable. */ }
  };

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if(canListLocations) loadLocations(); }, [canListLocations]);

  const openNew = () => {
    setEditId(null);
    setForm({ name: '', date: '', location: '', isOptional: false });
    setShow(true);
  };

  const openEdit = (h) => {
    setEditId(h._id);
    setForm({
      name: h.name || '',
      date: localDay(h.date),
      location: h.location || '',
      isOptional: !!h.isOptional,
    });
    setShow(true);
  };

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (editId) {
        await axios.put(api(`/api/holidays/${editId}`), form, authHeaders());
      } else {
        await axios.post(api('/api/holidays'), form, authHeaders());
      }
      setShow(false);
      await load();
    } catch (e) {
      setError(e?.response?.data?.message || 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id) => {
    if (!window.confirm('Delete this holiday?')) return;
    setBusy(true);
    try {
      await axios.delete(api(`/api/holidays/${id}`), authHeaders());
      await load();
    } catch (e) {
      setError(e?.response?.data?.message || 'Delete failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ProtectedRoute roles={['Admin','HR','Manager','Employee']} modules={['LeaveManagement']}>
      <Container className="mt-4">
        <div className="d-flex justify-content-between align-items-center mb-3">
          <h3>Holiday Calendar</h3>
          {isAdminOrHR && <div className="d-flex gap-2 flex-wrap">
            <Button variant="outline-primary" onClick={()=>setCalendar(true)}>Indian calendar</Button>
            <Button onClick={openNew}>Add Holiday</Button>
          </div>}
        </div>

        {error && <Alert variant="danger">{error}</Alert>}

        <Card className="mb-3">
          <Card.Body>
            <Row className="g-2">
              <Col md={3}>
                <Form.Label htmlFor="holiday-filter-from">From</Form.Label>
                <Form.Control id="holiday-filter-from" type="date" value={filter.from} onChange={(e)=>setFilter({...filter, from: e.target.value})}/>
              </Col>
              <Col md={3}>
                <Form.Label htmlFor="holiday-filter-to">To</Form.Label>
                <Form.Control id="holiday-filter-to" type="date" value={filter.to} onChange={(e)=>setFilter({...filter, to: e.target.value})}/>
              </Col>
              {role!=='Employee'&&<Col md={3}>
                <Form.Label htmlFor="holiday-filter-location">Location</Form.Label>
                <Form.Select id="holiday-filter-location" value={filter.location} onChange={(e)=>setFilter({...filter, location: e.target.value})}>
                  <option value="">All Locations</option>
                  {availableLocations.map(name => <option key={name}>{name}</option>)}
                </Form.Select>
              </Col>}
              <Col md={3} className="d-flex align-items-end">
                <Button variant="outline-secondary" onClick={()=>setFilter({ from:'', to:'', location:'' })}>Clear</Button>
              </Col>
            </Row>
          </Card.Body>
        </Card>

        <Card>
          <Card.Body>
            <Table bordered responsive hover>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Name</th>
                  <th>Location</th>
                  <th>Optional</th>
                  {isAdminOrHR && <th style={{width:160}}>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {displayRows.length ? displayRows.map(h => (
                  <tr key={h._id}>
                    <td>{new Date(h.date).toLocaleDateString()}</td>
                    <td>{h.name}</td>
                    <td>{h.location || <em>All</em>}</td>
                    <td>{h.isOptional ? <Badge bg="warning">Optional</Badge> : '—'}</td>
                    {isAdminOrHR && (
                      <td>
                        <Button size="sm" variant="warning" className="me-2" onClick={()=>openEdit(h)} disabled={busy}>Edit</Button>
                        <Button size="sm" variant="danger" onClick={()=>remove(h._id)} disabled={busy}>Delete</Button>
                      </td>
                    )}
                  </tr>
                )) : (
                  <tr><td colSpan={isAdminOrHR ? 5 : 4}>No holidays</td></tr>
                )}
              </tbody>
            </Table>
          </Card.Body>
        </Card>

        {calendar && <IndianCalendar locations={locations.map(l=>l.name)} onClose={()=>setCalendar(false)} onSaved={load}/>}

        <Modal show={show} onHide={()=>setShow(false)} centered>
          <Modal.Header closeButton>
            <Modal.Title>{editId ? 'Edit Holiday' : 'Add Holiday'}</Modal.Title>
          </Modal.Header>
          <Form onSubmit={save}>
            <Modal.Body>
              <Form.Group className="mb-3">
                <Form.Label>Name</Form.Label>
                <Form.Control value={form.name} onChange={(e)=>setForm({...form, name: e.target.value})} required />
              </Form.Group>
              <Form.Group className="mb-3">
                <Form.Label>Date</Form.Label>
                <Form.Control type="date" value={form.date} onChange={(e)=>setForm({...form, date: e.target.value})} required />
              </Form.Group>
              <Form.Group className="mb-3">
                <Form.Label>Location (optional)</Form.Label>
                <Form.Select value={form.location} onChange={(e)=>setForm({...form, location: e.target.value})}>
                  <option value="">All Locations</option>
                  {availableLocations.map(name => <option key={name}>{name}</option>)}
                </Form.Select>
                <small className="text-muted">Blank means all locations.</small>
              </Form.Group>
              <Form.Group>
                <Form.Check
                  type="checkbox"
                  label="Optional holiday (does not auto-deduct leave)"
                  checked={!!form.isOptional}
                  onChange={(e)=>setForm({...form, isOptional: e.target.checked})}
                />
              </Form.Group>
              {error && <Alert variant="danger" className="mt-3">{error}</Alert>}
            </Modal.Body>
            <Modal.Footer>
              <Button variant="secondary" onClick={()=>setShow(false)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save'}</Button>
            </Modal.Footer>
          </Form>
        </Modal>
      </Container>
    </ProtectedRoute>
  );
}
