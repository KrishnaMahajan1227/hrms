import { useEffect, useState } from 'react';
import { Alert, Button, Card, Form } from 'react-bootstrap';
import axios from 'axios';
import { apiBase } from '../api';

const url = apiBase + '/api/org-structure/working-week';
const week = [[1,'Monday'],[2,'Tuesday'],[3,'Wednesday'],[4,'Thursday'],[5,'Friday'],[6,'Saturday'],[0,'Sunday']];

export default function WorkingWeek() {
  const [offs, setOffs] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    setError('');
    axios.get(url, { signal: c.signal, fresh: true })
      .then(({ data }) => setOffs(data.weeklyOffs))
      .catch((e) => !c.signal.aborted && setError(e.response?.data?.message || 'Could not load the working week.'));
    return () => c.abort();
  }, [attempt]);
  async function save(e) {
    e.preventDefault();
    setBusy(true); setError(''); setSaved('');
    try {
      const { data } = await axios.put(url, { weeklyOffs: offs });
      setOffs(data.weeklyOffs);
      setSaved('Working week saved.');
    } catch (x) {
      setError(x.response?.data?.message || 'Could not save the working week.');
    } finally { setBusy(false); }
  }
  return (
    <Card className="org-card mb-4">
      <Card.Header className="org-card__header"><span>Working week</span></Card.Header>
      <Card.Body className="org-card__body">
        {error && <Alert variant="danger">{error} {!offs && <Button variant="light" onClick={() => retry(attempt + 1)}>Retry</Button>}</Alert>}
        {saved && <Alert variant="success">{saved}</Alert>}
        {offs && (
          <Form onSubmit={save}>
            <p>Tick the days your company works. Unticked days are weekly offs.</p>
            <div className="d-flex flex-wrap gap-3 mb-3">
              {week.map(([day, label]) => (
                <Form.Check key={day} id={'work-day-' + day} label={label} disabled={busy}
                  checked={!offs.includes(day)}
                  onChange={(e) => { setSaved(''); setOffs(e.target.checked ? offs.filter((d) => d !== day) : [...offs, day]); }} />
              ))}
            </div>
            <p className="text-muted small">
              Used for new leave requests, automatic absence marking, the attendance calendar and payroll working days.
              Approved leave and closed payroll keep their saved figures. After a change, rebuild any open payroll cycle.
            </p>
            <Button type="submit" className="org-btn-primary" disabled={busy || offs.length > 6}>
              {busy ? 'Saving…' : 'Save working week'}
            </Button>
          </Form>
        )}
      </Card.Body>
    </Card>
  );
}
