import { useContext, useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Modal } from 'react-bootstrap';
import axios from 'axios';
import { AuthContext } from '../../context/authContext';
import { apiBase } from '../../api';
const root = apiBase + '/api/performance/';
const day = (d) =>
  new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const message = (e) =>
  e.response?.data?.message ||
  e.response?.data?.errors?.[0]?.msg ||
  'Review unavailable. Please try again.';
function questions(r) {
  const fields = r.cycleId?.templateId?.sections?.flatMap((s) => s.questions || []) || [];
  return fields.length ? fields : [{ key: 'overall', label: 'Overall performance' }];
}
function Assessment({ label, data, qs }) {
  if (!data?.submittedAt) return null;
  return (
    <div className="assessment">
      <h3>{label}</h3>
      {(data.ratings || []).map((r) => (
        <div key={r.key} className="flow-row">
          <span>{qs.find((q) => q.key === r.key)?.label || r.key}</span>
          <b>{r.score}/5</b>
        </div>
      ))}
      <p>{data.comments}</p>
    </div>
  );
}
function mode(r, user, team) {
  const status = r.cycleId?.status;
  if (!team) return status === 'Open' && ['Pending', 'Self_Submitted'].includes(r.status) ? 'self' : '';
  if (!r.employeeId || r.employeeId._id === user.employeeId) return '';
  if (status === 'Open' && ['Self_Submitted', 'Manager_Submitted'].includes(r.status)) return 'manager';
  if (
    status === 'Calibration' &&
    ['HR', 'Admin'].includes(user.role) &&
    ['Manager_Submitted', 'Calibrated'].includes(r.status)
  )
    return 'final';
  return '';
}
const label = {
  self: 'Self review',
  manager: 'Manager review',
  final: 'Finalize rating',
  '': 'View review',
};
export default function MyReviews({ team = false }) {
  const { user } = useContext(AuthContext);
  const [rows, setRows] = useState([]),
    [loading, load] = useState(true),
    [attempt, refresh] = useState(0),
    [error, fail] = useState(''),
    [success, notify] = useState(''),
    [active, open] = useState(null),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    load(true);
    fail('');
    axios
      .get(root + (team ? 'manager' : 'me') + '/reviews', { signal: c.signal })
      .then((r) => {
        if (!c.signal.aborted) setRows(r.data);
      })
      .catch((e) => !c.signal.aborted && fail(message(e)))
      .finally(() => !c.signal.aborted && load(false));
    return () => c.abort();
  }, [team, attempt]);
  const action = active ? mode(active, user, team) : '',
    qs = active ? questions(active) : [];
  const submit = async (e) => {
    e.preventDefault();
    if (busy || !action) return;
    const f = new FormData(e.currentTarget);
    const final = action === 'final';
    const body = final
      ? { finalRating: Number(f.get('finalRating')), notes: f.get('notes') }
      : {
          ratings: qs.map((q, i) => ({ key: q.key, score: Number(f.get('q' + i)) })),
          comments: f.get('comments'),
        };
    const url =
      root +
      (final ? 'admin' : team ? 'manager' : 'me') +
      '/reviews/' +
      active._id +
      '/' +
      (final ? 'finalize' : action);
    setBusy(true);
    fail('');
    try {
      await axios.put(url, body);
      notify(final ? 'Rating finalized.' : 'Review submitted.');
      open(null);
      refresh((n) => n + 1);
    } catch (err) {
      fail(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="flow-page">
      <header className="flow-head">
        <div>
          <h1>{team ? 'Team reviews' : 'My reviews'}</h1>
          <p>Review goals and feedback for each performance period.</p>
        </div>
        <div className="flow-row">
          <Link to={team ? '/performance/team-goals' : '/performance/my-goals'}>
            {team ? 'Team goals' : 'My goals'}
          </Link>
          {team && ['Admin', 'HR'].includes(user.role) && (
            <Link to="/performance/admin-cycle">Review cycles</Link>
          )}
        </div>
      </header>
      {error && !active && (
        <p role="alert" className="alert alert-danger">
          {error}{' '}
          <button className="btn btn-light" onClick={() => refresh((n) => n + 1)}>
            Retry
          </button>
        </p>
      )}
      {success && (
        <p role="status" className="alert alert-success">
          {success}
        </p>
      )}
      {loading ? (
        <p>Loading reviews…</p>
      ) : (
        !error &&
        !rows.length && (
          <div className="flow-box">
            No reviews yet. HR or an administrator can open a cycle and generate reviews.
          </div>
        )
      )}
      {rows.map((r) => (
        <article key={r._id} className="flow-box flow-row">
          <div>
            <small>
              {r.cycleId?.status} · {r.status.replaceAll('_', ' ')} · {r.goals.length} goals
            </small>
            <h2>
              {team && (r.employeeId?.name || 'Employee') + ' · '}
              {r.cycleId?.name}
            </h2>
            {r.cycleId && (
              <small>
                {day(r.cycleId.periodStart)} – {day(r.cycleId.periodEnd)}{' '}
                {r.finalRating ? ' · Final rating ' + r.finalRating + '/5' : ''}
              </small>
            )}
          </div>
          <button
            className="btn btn-outline-primary"
            onClick={() => {
              fail('');
              notify('');
              open(r);
            }}
          >
            {label[mode(r, user, team)]}
          </button>
        </article>
      ))}
      {active && (
        <Modal show centered scrollable size="lg" onHide={() => !busy && open(null)}>
          <Modal.Header closeButton>
            <Modal.Title>
              {label[action]} · {team ? active.employeeId?.name : active.cycleId?.name}
            </Modal.Title>
          </Modal.Header>
          <Modal.Body className="review-body">
            <h3>{active.goalSnapshot ? 'Goals at self review' : 'Goals for this period'}</h3>
            {active.goals.map((g) => (
              <p className="flow-row" key={g._id}>
                {g.title}
                <strong>
                  {g.progress}% · {g.status}
                </strong>
              </p>
            ))}
            {!active.goals.length && <p>No personal goals for this period.</p>}
            {action !== 'self' && <Assessment label="Self assessment" data={active.self} qs={qs} />}
            {action !== 'manager' && (
              <Assessment label="Manager assessment" data={active.manager} qs={qs} />
            )}
            {active.finalRating && (
              <div className="assessment">
                <h3>Final rating · {active.finalRating}/5</h3>
                <p>{active.calibrationNotes}</p>
              </div>
            )}
            {action && (
              <form id="review-form" className="suite-form" onSubmit={submit}>
                {action === 'final' ? (
                  <>
                    <label className="full">
                      Final rating (1–5)
                      <input
                        name="finalRating"
                        type="number"
                        min={1}
                        max={5}
                        step=".01"
                        required
                        defaultValue={active.finalRating}
                      />
                    </label>
                    <label className="full">
                      Feedback for the employee
                      <textarea name="notes" defaultValue={active.calibrationNotes} rows={3} />
                    </label>
                  </>
                ) : (
                  <>
                    <h3 className="full mt-3">Rate each area from 1 to 5</h3>
                    {qs.map((q, i) => (
                      <label key={q.key}>
                        {q.label}
                        <select
                          name={'q' + i}
                          required
                          defaultValue={
                            active[action]?.ratings?.find((r) => r.key === q.key)?.score || ''
                          }
                        >
                          <option value="">Select a rating</option>
                          {[1, 2, 3, 4, 5].map((n) => (
                            <option key={n}>{n}</option>
                          ))}
                        </select>
                      </label>
                    ))}
                    <label className="full">
                      Overall comments
                      <textarea rows={3} name="comments" defaultValue={active[action]?.comments} />
                    </label>
                  </>
                )}
              </form>
            )}
          </Modal.Body>
          <Modal.Footer>
            {error && (
              <span role="alert" className="text-danger me-auto">
                {error}
              </span>
            )}
            <button className="btn btn-light" onClick={() => open(null)} disabled={busy}>
              Close
            </button>
            {action && (
              <button className="btn btn-primary" type="submit" form="review-form" disabled={busy}>
                {action === 'final' ? 'Save final rating' : 'Submit review'}
              </button>
            )}
          </Modal.Footer>
        </Modal>
      )}
    </section>
  );
}
