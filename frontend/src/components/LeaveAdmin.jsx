import { useEffect, useState } from 'react';
import { Alert, Button, Form, Modal } from 'react-bootstrap';
import axios from 'axios';
import { apiBase } from '../api';

function Dialog({ title, onClose, onSubmit, children, label, ready = true }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError('');
    try {
      await onSubmit(new FormData(form));
    } catch (e) {
      setError(e.response?.data?.message || 'Could not save. Please try again.');
      setBusy(false);
    }
  }
  return (
    <Modal show centered onHide={() => !busy && onClose()}>
      <Modal.Header closeButton><Modal.Title>{title}</Modal.Title></Modal.Header>
      <Form onSubmit={submit}>
        <Modal.Body>{error && <Alert variant="danger">{error}</Alert>}{children}</Modal.Body>
        <Modal.Footer><Button type="submit" disabled={busy || !ready}>{label}</Button></Modal.Footer>
      </Form>
    </Modal>
  );
}

const field = (name, label, props) => (
  <Form.Group className="mb-3" controlId={'leave-' + name}>
    <Form.Label>{label}</Form.Label>
    <Form.Control name={name} required {...props} />
  </Form.Group>
);

const settings = [['casual', 'Casual leave per year'], ['sick', 'Sick leave per year'], ['maternity', 'Maternity leave (working days)'],
  ['carryCasual', 'Most unused casual days carried to next year'], ['carrySick', 'Most unused sick days carried to next year']];

export function LeaveSettings({ onClose, onSaved }) {
  const [policy, setPolicy] = useState(null);
  useEffect(() => {
    axios.get(apiBase + '/api/leaves/policy').then((r) => setPolicy(r.data)).catch(() => onClose());
  }, []);
  return (
    <Dialog title="Leave settings" label="Save settings" ready={!!policy} onClose={onClose} onSubmit={async (values) => {
      const body = Object.fromEntries(settings.map(([key]) => [key, Number(values.get(key))]));
      await axios.put(apiBase + '/api/leaves/policy', { ...body, applyNow: values.has('applyNow') });
      onSaved('Leave settings saved.');
    }}>
      {!policy ? <p>Loading…</p> : <>
        {settings.map(([key, label]) => <div key={key}>{field(key, label, { type: 'number', min: 0, max: 366, step: 0.5, defaultValue: policy[key] })}</div>)}
        <Form.Check id="leave-apply-now" name="applyNow" label="Also change this year’s balances by the difference" />
        <p className="text-muted small mt-2 mb-0">Balances renew automatically every 1 January.</p>
      </>}
    </Dialog>
  );
}

export function RecordMaternity({ people, onClose, onSaved }) {
  return (
    <Dialog title="Record maternity leave" label="Save as approved" ready={!!people.length} onClose={onClose} onSubmit={async (values) => {
      await axios.post(apiBase + '/api/leaves/maternity', Object.fromEntries(values));
      onSaved('Maternity leave recorded.');
    }}>
      <Form.Group className="mb-3" controlId="leave-employee">
        <Form.Label>Employee</Form.Label>
        <Form.Select name="employeeId" required>
          <option value="">{people.length ? 'Select employee' : 'No employees available'}</option>
          {people.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
        </Form.Select>
      </Form.Group>
      {field('startDate', 'From', { type: 'date' })}
      {field('endDate', 'To', { type: 'date' })}
      {field('reason', 'Note', { maxLength: 500 })}
    </Dialog>
  );
}
