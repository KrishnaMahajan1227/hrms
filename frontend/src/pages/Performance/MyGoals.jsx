import { useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Modal } from 'react-bootstrap';
import { Plus, Target } from 'lucide-react';
import axios from 'axios';
import { apiBase } from '../../api';
import { AuthContext } from '../../context/authContext';
import StaffProfile from '../../components/StaffProfile';

const date = (v) => v?.slice(0, 10) || '';
const errorText = (e) => e.response?.data?.message || 'Unable to update goals. Please try again.';
export default function MyGoals({ team = false }) {
  const { user } = useContext(AuthContext);
  const api = apiBase + '/api/performance/' + (team ? 'manager' : 'me') + '/goals';
  const [goals, setGoals] = useState([]),
    [people, setPeople] = useState([]),
    [filter, choose] = useState('');
  const [editing, edit] = useState(null),
    [note, comment] = useState(false),
    [busy, setBusy] = useState(false);
  const [loading, load] = useState(true),
    [error, fail] = useState(''),
    [attempt, retry] = useState(0),
    [success, notify] = useState('');
  const full = team || !editing?._id || editing.createdBy?._id === user._id;
  const personal = !team && !user.employeeId;
  useEffect(() => {
    if (personal) return;
    const c = new AbortController();
    load(true);
    fail('');
    Promise.all([
      axios.get(api, { params: team ? { ownerType: 'Employee' } : {}, signal: c.signal }),
      team ? axios.get(apiBase + '/api/employees', { signal: c.signal }) : null,
    ])
      .then(([g, p]) => {
        if (!c.signal.aborted) {
          setGoals(g.data);
          setPeople(
            (p?.data || [])
              .filter((e) => !e.userId?.disabled)
              .sort((a, b) => (a.name || '').localeCompare(b.name || '')),
          );
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(errorText(e));
      })
      .finally(() => {
        if (!c.signal.aborted) load(false);
      });
    return () => c.abort();
  }, [api, attempt, team, personal]);
  function open(g, feedback = false) {
    comment(feedback);
    fail('');
    notify('');
    edit(g);
  }
  async function save(e) {
    e.preventDefault();
    if (busy) return;
    const b = Object.fromEntries(new FormData(e.currentTarget));
    if (!note) b.progress = Number(b.progress);
    if (b.weight) b.weight = Number(b.weight);
    setBusy(true);
    fail('');
    try {
      if (note) await axios.post(api + '/' + editing._id + '/feedback', b);
      else if (editing._id) await axios.put(api + '/' + editing._id, b);
      else await axios.post(api, b);
      if (b.ownerId && filter) choose(b.ownerId);
      edit(null);
      notify(note ? 'Feedback shared with the employee.' : 'Goal saved.');
      retry((n) => n + 1);
    } catch (err) {
      fail(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  const visible = goals.filter((g) => !filter || g.ownerId === filter);
  return (
    <section className="flow-page">
      <header className="flow-head">
        <div>
          <h1>{team ? 'Team goals' : 'My goals'}</h1>
          <p>
            {team
              ? 'Assign goals and give feedback on progress.'
              : 'Track your own goals and those assigned to you.'}
          </p>
        </div>
        {!personal && (
          <button
            className="btn btn-primary"
            disabled={loading || (team && !people.length)}
            onClick={() => open({})}
          >
            <Plus size={17} /> {team ? 'Assign goal' : 'New goal'}
          </button>
        )}
      </header>
      <div className="flow-switch">
        {team && (
          <select
            className="form-select"
            aria-label="Filter employee"
            value={filter}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">All employees</option>
            {people.map((e) => (
              <option key={e._id} value={e._id}>
                {e.name} · {e.department}
              </option>
            ))}
          </select>
        )}
        {user.role !== 'Employee' && (
          <Link to={team ? '/performance/my-goals' : '/performance/team-goals'}>
            {team ? 'My goals' : 'Team goals'}
          </Link>
        )}
        <Link to={team ? '/performance/team-reviews' : '/performance/my-reviews'}>
          {team ? 'Team reviews' : 'My reviews'} →
        </Link>
      </div>
      {error && !editing && (
        <div className="alert alert-danger" role="alert">
          {error}{' '}
          <button className="btn btn-light" onClick={() => retry((n) => n + 1)}>
            Retry
          </button>
        </div>
      )}
      {success && (
        <div role="status" className="alert alert-success">
          {success}
        </div>
      )}
      {personal ? (
        user.role === 'Employee' ? (
          <p>Ask HR to link your employee profile.</p>
        ) : (
          <StaffProfile />
        )
      ) : loading ? (
        <p role="status">Loading goals…</p>
      ) : (
        !error &&
        !visible.length && (
          <div className="flow-box">
            <Target size={22} />
            <h2>{team && !people.length ? 'No team members yet' : 'No goals yet'}</h2>
            <p>
              {team && !people.length
                ? 'Assign reporting managers in the employee directory.'
                : 'Add a measurable target to start tracking progress.'}
            </p>
          </div>
        )
      )}
      {visible.map((g) => {
        const mine = g.ownerId === user.employeeId;
        const canChange =
          team ||
          (g.ownerType === 'Employee' && (g.status === 'Active' || g.createdBy?._id === user._id));
        return (
          <article className="flow-box goal" key={g._id}>
            <div className="flow-row">
              <small>
                {team
                  ? people.find((p) => p._id === g.ownerId)?.name || 'Employee'
                  : g.ownerType === 'Employee'
                    ? g.createdBy?._id === user._id
                      ? 'Personal goal'
                      : 'Assigned goal'
                    : g.ownerType + ' goal'}
                {g.createdBy && ' · Set by ' + g.createdBy.name}
              </small>
              <small>
                {g.status} · Weight {g.weight}
              </small>
            </div>
            <h2>{g.title}</h2>
            {g.description && <p>{g.description}</p>}
            <div className="goal-meter">
              <progress value={g.progress} max={100} aria-label={g.title} />
              <b>{g.progress}%</b>
            </div>
            <div className="flow-row">
              <small>
                {g.startDate && 'From ' + date(g.startDate) + ' · '}
                {g.endDate ? 'Due ' + date(g.endDate) : 'No deadline'}
              </small>
              <div className="flow-row">
                {team && !mine && (
                  <button className="btn btn-light" onClick={() => open(g, true)}>
                    Give feedback
                  </button>
                )}
                {canChange && (
                  <button className="btn btn-outline-primary" onClick={() => open(g)}>
                    {team || g.createdBy?._id === user._id ? 'Edit goal' : 'Update progress'}
                  </button>
                )}
              </div>
            </div>
            {!!g.feedback?.length && (
              <details open>
                <summary>Feedback ({g.feedback.length})</summary>
                {g.feedback.map((f) => (
                  <blockquote key={f._id}>
                    <small>
                      {f.author?.name || 'Reviewer'} · {date(f.at)} · {f.progress}%
                    </small>
                    {f.note}
                  </blockquote>
                ))}
              </details>
            )}
          </article>
        );
      })}
      {editing && (
        <Modal show centered scrollable onHide={() => !busy && edit(null)}>
          <Modal.Header closeButton>
            <Modal.Title>
              {note
                ? 'Give feedback'
                : editing._id
                  ? full
                    ? 'Edit goal'
                    : 'Update progress'
                  : team
                    ? 'Assign goal'
                    : 'New goal'}
            </Modal.Title>
          </Modal.Header>
          <Modal.Body>
            <form id="goal-form" className="suite-form" onSubmit={save}>
              {(note || !full) && <strong className="full">{editing.title}</strong>}
              {note ? (
                <label className="full">
                  Feedback for the employee
                  <textarea rows={4} name="note" required maxLength={1000} />
                </label>
              ) : (
                <>
                  {team && !editing._id && (
                    <label className="full">
                      Employee
                      <select name="ownerId" required defaultValue={filter}>
                        <option value="">Choose an employee</option>
                        {people.map((p) => (
                          <option key={p._id} value={p._id}>
                            {p.name} · {p.department}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {full && (
                    <>
                      <label className="full">
                        Goal title
                        <input name="title" maxLength={150} defaultValue={editing.title} required />
                      </label>
                      <label className="full">
                        Success criteria
                        <textarea
                          name="description"
                          rows={3}
                          maxLength={2000}
                          defaultValue={editing.description}
                        />
                      </label>
                      <label>
                        Start date
                        <input name="startDate" type="date" defaultValue={date(editing.startDate)} />
                      </label>
                      <label>
                        Due date
                        <input name="endDate" type="date" defaultValue={date(editing.endDate)} />
                      </label>
                      <label>
                        Weight
                        <input
                          name="weight"
                          type="number"
                          min="1"
                          max="100"
                          step="any"
                          required
                          defaultValue={editing.weight ?? 1}
                        />
                      </label>
                      <label>
                        Status
                        <select name="status" defaultValue={editing.status || 'Active'}>
                          <option>Active</option>
                          <option>Closed</option>
                        </select>
                      </label>
                    </>
                  )}
                  <label className="full">
                    Progress (%)
                    <input
                      type="number"
                      name="progress"
                      required
                      min="0"
                      max="100"
                      step="any"
                      defaultValue={editing.progress ?? 0}
                    />
                  </label>
                </>
              )}
            </form>
          </Modal.Body>
          <Modal.Footer>
            {error && (
              <small role="alert" className="text-danger me-auto">
                {error}
              </small>
            )}
            <button className="btn btn-light" disabled={busy} onClick={() => edit(null)}>
              Cancel
            </button>
            <button className="btn btn-primary" type="submit" form="goal-form" disabled={busy}>
              {note ? 'Send feedback' : 'Save goal'}
            </button>
          </Modal.Footer>
        </Modal>
      )}
    </section>
  );
}
