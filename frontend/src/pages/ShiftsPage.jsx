import { apiBase } from '../api';
import { useState, useEffect, useContext } from 'react';
import { Container, Card, Table, Button, Form, Modal, Alert, Row, Col } from 'react-bootstrap';
import axios from 'axios';
import ProtectedRoute from '../components/ProtectedRoute';
import { AuthContext } from '../context/authContext';

const api = (p) => `${apiBase}${p}`;
const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });

export default function ShiftsPage() {
  const { user } = useContext(AuthContext) || {};
  const role = user?.role || '';
  const isAdminOrHR = role === 'Admin' || role === 'HR';

  const [shifts, setShifts] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const [showShiftModal, setShowShiftModal] = useState(false);
  const [editId, setEditId] = useState(null);
  const [form, setForm] = useState({ name: '', startTime: '', endTime: '', gracePeriodMins: 15, isDefault: false });

  const [showAssignModal, setShowAssignModal] = useState(false);
  const [assignForm, setAssignForm] = useState({ employeeId: '', shiftId: '', effectiveFrom: '' });

  const load = async () => {
    try {
      const [sRes, aRes, eRes] = await Promise.all([
        axios.get(api('/api/shifts'), authHeaders()),
        axios.get(api('/api/shifts/assign'), authHeaders()),
        axios.get(api('/api/employees?fields=names'), authHeaders()),
      ]);
      setShifts(sRes.data || []);
      setAssignments(aRes.data || []);
      setEmployees(eRes.data || []);
    } catch { /* Keep the page usable when supplemental data is unavailable. */ }
  };

  useEffect(()=>{ load(); }, []);

  const openNew = () => {
    setEditId(null);
    setForm({ name: '', startTime: '', endTime: '', gracePeriodMins: 15, isDefault: false });
    setShowShiftModal(true);
  };

  const openEdit = (s) => {
    setEditId(s._id);
    setForm({
      name: s.name || '',
      startTime: s.startTime || '',
      endTime: s.endTime || '',
      gracePeriodMins: s.gracePeriodMins || 15,
      isDefault: !!s.isDefault,
    });
    setShowShiftModal(true);
  };

  const saveShift = async (e) => {
    e.preventDefault(); setErr(''); setMsg(''); setBusy(true);
    try {
      if (editId) {
        await axios.put(api(`/api/shifts/${editId}`), form, authHeaders());
      } else {
        await axios.post(api('/api/shifts'), form, authHeaders());
      }
      setMsg('Shift saved');
      setShowShiftModal(false);
      await load();
    } catch (e) {
      setErr(e?.response?.data?.message || 'Failed');
    } finally { setBusy(false); }
  };

  const saveAssign = async (e) => {
    e.preventDefault(); setErr(''); setMsg(''); setBusy(true);
    try {
      await axios.post(api('/api/shifts/assign'), assignForm, authHeaders());
      setMsg('Shift assigned');
      setShowAssignModal(false);
      setAssignForm({ employeeId: '', shiftId: '', effectiveFrom: '' });
      await load();
    } catch (e) {
      setErr(e?.response?.data?.message || 'Failed');
    } finally { setBusy(false); }
  };

  return (
    <ProtectedRoute roles={['Admin','HR','Manager']} modules={['Attendance']}>
      <Container className="mt-4">
        <div className="d-flex justify-content-between align-items-center">
          <h3>Shift Management</h3>
          {isAdminOrHR && (
            <div className="d-flex gap-2">
              <Button onClick={openNew}>Add Shift</Button>
              <Button onClick={()=>setShowAssignModal(true)}>Assign Shift</Button>
            </div>
          )}
        </div>
        {err && <Alert variant="danger" className="mt-2">{err}</Alert>}
        {msg && <Alert variant="success" className="mt-2">{msg}</Alert>}

        <Card className="mb-3 mt-3">
          <Card.Header>Defined Shifts</Card.Header>
          <Card.Body>
            <Table bordered responsive>
              <thead>
                <tr><th>Name</th><th>Start</th><th>End</th><th>Grace (mins)</th><th>Default</th>{isAdminOrHR && <th style={{width:120}}>Action</th>}</tr>
              </thead>
              <tbody>
                {shifts.length ? shifts.map(s => (
                  <tr key={s._id}>
                    <td>{s.name}</td>
                    <td>{s.startTime}</td>
                    <td>{s.endTime}</td>
                    <td>{s.gracePeriodMins}</td>
                    <td>{s.isDefault ? 'Yes' : 'No'}</td>
                    {isAdminOrHR && <td><Button size="sm" onClick={()=>openEdit(s)}>Edit</Button></td>}
                  </tr>
                )) : <tr><td colSpan={isAdminOrHR ? 6 : 5}>No shifts</td></tr>}
              </tbody>
            </Table>
          </Card.Body>
        </Card>

        <Card>
          <Card.Header>Shift Assignments</Card.Header>
          <Card.Body>
            <Table bordered responsive>
              <thead>
                <tr><th>Employee</th><th>Shift</th><th>Effective From</th><th>Effective To</th></tr>
              </thead>
              <tbody>
                {assignments.length ? assignments.map(a => (
                  <tr key={a._id}>
                    <td>{a.employeeId?.name || '—'}</td>
                    <td>{a.shiftId?.name || '—'}</td>
                    <td>{a.effectiveFrom ? new Date(a.effectiveFrom).toLocaleDateString() : '—'}</td>
                    <td>{a.effectiveTo ? new Date(a.effectiveTo).toLocaleDateString() : '—'}</td>
                  </tr>
                )) : <tr><td colSpan="4">No assignments</td></tr>}
              </tbody>
            </Table>
          </Card.Body>
        </Card>

        {/* Add/Edit Shift Modal */}
        <Modal show={showShiftModal} onHide={()=>setShowShiftModal(false)} centered>
          <Modal.Header closeButton><Modal.Title>{editId ? 'Edit Shift' : 'Add Shift'}</Modal.Title></Modal.Header>
          <Form onSubmit={saveShift}>
            <Modal.Body>
              <Row className="g-2">
                <Col md={6}>
                  <Form.Label>Name</Form.Label>
                  <Form.Control value={form.name} onChange={(e)=>setForm({...form, name: e.target.value})} required/>
                </Col>
                <Col md={3}>
                  <Form.Label>Start</Form.Label>
                  <Form.Control type="time" value={form.startTime} onChange={(e)=>setForm({...form, startTime: e.target.value})} required/>
                </Col>
                <Col md={3}>
                  <Form.Label>End</Form.Label>
                  <Form.Control type="time" value={form.endTime} onChange={(e)=>setForm({...form, endTime: e.target.value})} required/>
                </Col>
                <Col md={4}>
                  <Form.Label>Grace (mins)</Form.Label>
                  <Form.Control type="number" value={form.gracePeriodMins} onChange={(e)=>setForm({...form, gracePeriodMins: Number(e.target.value) || 0})}/>
                </Col>
                <Col md={4} className="d-flex align-items-end">
                  <Form.Check
                    type="checkbox"
                    label="Default"
                    checked={!!form.isDefault}
                    onChange={(e)=>setForm({...form, isDefault: e.target.checked})}
                  />
                </Col>
              </Row>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="secondary" onClick={()=>setShowShiftModal(false)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save'}</Button>
            </Modal.Footer>
          </Form>
        </Modal>

        {/* Assign Shift Modal */}
        <Modal show={showAssignModal} onHide={()=>setShowAssignModal(false)} centered>
          <Modal.Header closeButton><Modal.Title>Assign Shift</Modal.Title></Modal.Header>
          <Form onSubmit={saveAssign}>
            <Modal.Body>
              <Row className="g-2">
                <Col md={6}>
                  <Form.Label>Employee</Form.Label>
                  <Form.Select value={assignForm.employeeId} onChange={(e)=>setAssignForm({...assignForm, employeeId: e.target.value})} required>
                    <option value="">Select</option>
                    {employees.map(e => <option key={e._id} value={e._id}>{e.name}</option>)}
                  </Form.Select>
                </Col>
                <Col md={6}>
                  <Form.Label>Shift</Form.Label>
                  <Form.Select value={assignForm.shiftId} onChange={(e)=>setAssignForm({...assignForm, shiftId: e.target.value})} required>
                    <option value="">Select</option>
                    {shifts.map(s => <option key={s._id} value={s._id}>{s.name}</option>)}
                  </Form.Select>
                </Col>
                <Col md={6}>
                  <Form.Label>Effective From</Form.Label>
                  <Form.Control type="date" value={assignForm.effectiveFrom} onChange={(e)=>setAssignForm({...assignForm, effectiveFrom: e.target.value})} required/>
                </Col>
                <Col md={6}>
                  <Form.Label>Effective To (optional)</Form.Label>
                  <Form.Control type="date" value={assignForm.effectiveTo || ''} onChange={(e)=>setAssignForm({...assignForm, effectiveTo: e.target.value})}/>
                </Col>
              </Row>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="secondary" onClick={()=>setShowAssignModal(false)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save'}</Button>
            </Modal.Footer>
          </Form>
        </Modal>
      </Container>
    </ProtectedRoute>
  );
}
