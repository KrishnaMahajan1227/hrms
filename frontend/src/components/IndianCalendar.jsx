import { useEffect, useState } from 'react';
import { Alert, Button, Form, Modal, Table } from 'react-bootstrap';
import axios from 'axios';
import { apiBase } from '../api';

const url = apiBase + '/api/holidays/indian-calendar';
const label = (date) => new Date(date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const types = { gazetted: 'Govt. gazetted', restricted: 'Govt. restricted', fixed: 'Fixed date' };

// Admin and HR decide every holiday here. Nothing is selected on their behalf.
export default function IndianCalendar({ locations, onClose, onSaved }) {
  const [year, setYear] = useState(new Date().getFullYear());
  const [location, setLocation] = useState('');
  const [data, setData] = useState(null);
  const [changes, setChanges] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [attempt, setAttempt] = useState(0);
  const pending = Object.entries(changes);

  useEffect(() => {
    const c = new AbortController();
    setData(null); setChanges({}); setError('');
    axios.get(url, { signal: c.signal, fresh: true, params: { year, location } })
      .then((r) => setData(r.data))
      .catch((e) => !c.signal.aborted && setError(e.response?.data?.message || 'Could not load the calendar.'));
    return () => c.abort();
  }, [year, location, attempt]);

  const mayDiscard = () => !pending.length || window.confirm('Discard unsaved holiday choices?');
  const close = () => { if (!busy && mayDiscard()) onClose(); };
  async function save() {
    setBusy(true); setError(''); setSaved('');
    try {
      await axios.put(url, { year, location, choices: pending.map(([date, choice]) => ({ date, choice })) });
      setSaved(pending.length + ' date(s) saved.');
      setAttempt((n) => n + 1);
      await onSaved();
    } catch (e) {
      setError(e.response?.data?.message || 'Could not save the holidays.');
    } finally { setBusy(false); }
  }

  return (
    <Modal show onHide={close} size="lg" centered scrollable>
      <Modal.Header closeButton><Modal.Title>Indian holiday calendar</Modal.Title></Modal.Header>
      <Modal.Body>
        <div className="d-flex flex-wrap gap-3 mb-3">
          <Form.Group controlId="cal-year" style={{ minWidth: 120 }}>
            <Form.Label>Year</Form.Label>
            <Form.Select value={year} disabled={busy} onChange={(e) => { if (mayDiscard()) { setSaved(''); setYear(Number(e.target.value)); } }}>
              {Array.from({ length: 11 }, (_, i) => 2026 + i).map((y) => <option key={y}>{y}</option>)}
            </Form.Select>
          </Form.Group>
          <Form.Group controlId="cal-location" style={{ minWidth: 200 }}>
            <Form.Label>Applies to</Form.Label>
            <Form.Select value={location} disabled={busy} onChange={(e) => { if (mayDiscard()) { setSaved(''); setLocation(e.target.value); } }}>
              <option value="">All locations</option>
              {locations.map((name) => <option key={name}>{name}</option>)}
            </Form.Select>
          </Form.Group>
        </div>
        <p className="small text-muted">
          Full: office closed. Optional: an employee can request it. Choices are saved per location, so check
          that a date is not already marked under another one.
        </p>
        {data && !data.official && (
          <Alert variant="warning">
            The official festival list for {data.year} is not included in this version, so only fixed dates and
            Good Friday are shown. Add festivals with “Add Holiday” once their dates are announced.
          </Alert>
        )}
        {data?.official && (
          <p className="small text-muted">Festival dates follow the Government of India list for {data.year}. Moon-dependent dates can move.</p>
        )}
        {error && <Alert variant="danger">{error} {!data && <Button variant="light" onClick={() => setAttempt((n) => n + 1)}>Retry</Button>}</Alert>}
        {saved && <Alert variant="success">{saved}</Alert>}
        {!data && !error && <p role="status">Loading…</p>}
        {data && (
          <Table responsive hover size="sm">
            <thead><tr><th>Date</th><th>Occasion</th><th style={{ minWidth: 160 }}>Company holiday</th></tr></thead>
            <tbody>
              {data.items.map((item) => (
                <tr key={item.date}>
                  <td className="text-nowrap">{label(item.date)}</td>
                  <td>
                    {item.name}
                    <small className="d-block text-muted">
                      {types[item.type]}{item.moon ? ' · depends on moon sighting' : ''}
                      {item.savedName && item.savedName !== item.name ? ' · saved as ' + item.savedName : ''}
                    </small>
                  </td>
                  <td>
                    <Form.Select size="sm" aria-label={'Holiday choice for ' + item.name} disabled={busy}
                      value={changes[item.date] || item.choice}
                      onChange={(e) => {
                        const value = e.target.value;
                        setSaved('');
                        setChanges((all) => {
                          const next = { ...all, [item.date]: value };
                          if (value === item.choice) delete next[item.date];
                          return next;
                        });
                      }}>
                      <option value="none">Not a holiday</option>
                      <option value="full">Full holiday</option>
                      <option value="optional">Optional holiday</option>
                    </Form.Select>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" disabled={busy} onClick={close}>Close</Button>
        <Button disabled={busy || !pending.length} onClick={save}>{busy ? 'Saving…' : 'Save changes' + (pending.length ? ' (' + pending.length + ')' : '')}</Button>
      </Modal.Footer>
    </Modal>
  );
}
