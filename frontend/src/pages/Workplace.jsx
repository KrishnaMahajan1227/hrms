import useQuietRefresh from '../components/useQuietRefresh';

import { useCallback, useContext, useEffect, useState } from 'react';

import axios from 'axios';
import { apiBase } from '../api';
import { AuthContext } from '../context/authContext';

const url = (path) => apiBase + '/api/' + path;
const dateText = (date) =>
  new Date(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const timeText = (value) =>
  new Date(value).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
const errorText = (error) =>
  error.response?.data?.message || 'Could not complete the request. Please try again.';

function Field({ label, children }) {
  return (
    <label className="work-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export default function Workplace({ section }) {
  const { user } = useContext(AuthContext);
  const [rows, setRows] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [kind, setKind] = useState('Regularisation');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const load = useCallback(
    async (signal) => {
      const [requests, optional] = await Promise.all([
        axios.get(url('workplace/' + section), {signal}),
        section === 'requests' && user.employeeId ? axios.get(url('workplace/optional-holidays'), {signal}) : null,
      ]);
      if (signal?.aborted) return;
      setRows(requests.data);
      if (optional) setHolidays(optional.data);
    },
    [section, user.employeeId],
  );
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setMessage('');
    setRows([]);
    setLoading(true);
    load(controller.signal)
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorText(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [load]);
  useQuietRefresh(() => load().catch(() => {}), !busy && !loading && section === 'requests');

  async function action(operation, success, after) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await operation();
      if (after) after();
      await load();
      setMessage(success);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const payload = Object.fromEntries(new FormData(form));
    for (const key of ['clockIn', 'clockOut', 'publishAt', 'expiresAt']) {
      if (payload[key]) payload[key] = new Date(payload[key]).toISOString();
    }
    action(
      () => axios.post(url('workplace/' + section), payload),
      'Request submitted',
      () => form.reset(),
    );
  }
  const title = {
    requests: 'Attendance requests',
    bulletins: 'Notice board',
    directory: 'Team access',
    password: 'Change password',
  }[section];
  return (
    <section className="work-page">
      <header className="work-head">
        <h1>{title}</h1>
      </header>
      {error && (
        <p role="alert" className="alert alert-danger">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="alert alert-success">
          {message}
        </p>
      )}
      {loading && <p role="status">Loading…</p>}
      {section === 'requests' && (
        <>
          {user.employeeId && (
            <form onSubmit={submit} className="work-panel work-form">
              <h2>New request</h2>
              <Field label="Request type">
                <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option>Regularisation</option>
                  <option>Optional holiday</option>
                </select>
              </Field>
              {kind === 'Regularisation' ? (
                <>
                  <Field label="Correct clock-in">
                    <input type="datetime-local" name="clockIn" required />
                  </Field>
                  <Field label="Correct clock-out">
                    <input type="datetime-local" name="clockOut" required />
                  </Field>
                </>
              ) : (
                <Field label="Optional holiday">
                  <select name="holidayId" required defaultValue="">
                    <option value="">
                      {holidays.length ? 'Select a date' : 'No upcoming optional holidays'}
                    </option>
                    {holidays.map((h) => (
                      <option key={h._id} value={h._id}>
                        {h.name} · {dateText(h.date)}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Reason">
                <textarea name="reason" required maxLength="1000" />
              </Field>
              <button disabled={busy}>Submit request</button>
            </form>
          )}
          <div className="work-panel">
            <h2>Request history</h2>
            {!loading && !rows.length && <p>No attendance requests yet.</p>}
            {rows.map((r) => (
              <article className="work-item" key={r._id}>
                <div className="work-line">
                  <strong>
                    {r.employeeId?.name} · {r.kind}
                  </strong>
                  <span className={'status-pill ' + r.status}>{r.status}</span>
                </div>
                <small>
                  {r.clockIn ? timeText(r.clockIn) + ' – ' + timeText(r.clockOut) : dateText(r.date)}
                </small>
                <p>{r.reason}</p>
                {r.reviewedBy && (
                  <small>
                    {r.reviewedBy.name} · {r.decisionNote || r.status}
                  </small>
                )}
                {r.status === 'Pending' && r.employeeId?._id === user.employeeId && (
                  <button
                    disabled={busy}
                    className="secondary-action"
                    onClick={() =>
                      action(
                        () => axios.post(url('workplace/requests/' + r._id + '/withdraw')),
                        'Request withdrawn',
                      )
                    }
                  >
                    Withdraw request
                  </button>
                )}
                {user.role !== 'Employee' &&
                  r.employeeId?._id !== user.employeeId &&
                  r.status === 'Pending' && (
                    <form
                      className="decision-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const status = e.nativeEvent.submitter.value;
                        const decisionNote = new FormData(e.currentTarget).get('decisionNote');
                        action(
                          () => axios.put(url('workplace/requests/' + r._id), { status, decisionNote }),
                          'Decision recorded',
                        );
                      }}
                    >
                      <input
                        name="decisionNote"
                        aria-label="Decision note"
                        placeholder="Decision note (required for rejection)"
                        maxLength="1000"
                      />
                      <button value="Approved" disabled={busy}>
                        Approve
                      </button>
                      <button value="Rejected" className="secondary-action" disabled={busy}>
                        Reject
                      </button>
                    </form>
                  )}
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
