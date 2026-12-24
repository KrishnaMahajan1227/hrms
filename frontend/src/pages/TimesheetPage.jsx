import { useCallback, useContext, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { ChevronLeft, ChevronRight, Lock, Plus, Trash2 } from 'lucide-react';
import { apiBase } from '../api';
import { AuthContext } from '../context/authContext';
import ProtectedRoute from '../components/ProtectedRoute';
import ProjectDialog from '../components/ProjectDialog';
import StaffProfile from '../components/StaffProfile';
import TimeRange from '../components/TimeRange';
import useQuietRefresh from '../components/useQuietRefresh';
import { duration, hoursBetween, timeLabel } from '../components/time';
import '../styles/TimesheetPage.css';
import '../styles/projects.css';

const url = apiBase + '/api/timesheets';
const iso = (d) => d.toLocaleDateString('en-CA');
const move = (date, n) => { const d = new Date(date + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
const dayIndex = (date) => (new Date(date + 'T12:00:00').getDay() + 6) % 7;
const nice = (date) => new Date(date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
const message = (e) => e.response?.data?.message || e.message || 'Something went wrong.';
const sum = (rows) => rows.reduce((t, r) => t + Number(r.hours || 0), 0);
const dayRows = (sheet, date) => (sheet?.entries || [])
  .filter((e) => e.day === dayIndex(date) && (e.hours > 0 || e.task || e.notes))
  .sort((a, b) => (a.start || '').localeCompare(b.start || ''));
let nextKey = 0;
const withKey = (row) => ({ ...row, key: ++nextKey, other: !row.taskId && Boolean(row.task) });
const billed = (rows) => rows.some((r) => r.billedHours != null) ? ', billable ' + duration(rows.reduce((t, r) => t + (r.billedHours || 0), 0)) : '';

function Entries({ rows }) {
  return rows.map((r, i) => (
    <div className="td-line" key={i}>
      <b>{r.start ? timeLabel(r.start) + ' to ' + timeLabel(r.end) : 'No time given'}</b>
      <span>{[r.project, r.task].filter(Boolean).join(': ')}{r.notes && <small>{r.notes}</small>}</span>
      <b>{duration(r.hours)}</b>
    </div>
  ));
}

function RequestDialog({ date, today, close, done }) {
  const past = date < today ? date : move(today, -1);
  const [dates, setDates] = useState([past]);
  const [extra, setExtra] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function send(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await axios.post(url + '/requests', { dates, reason });
      done('Request sent to your manager.');
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }
  return (
    <ProjectDialog close={close} preventClose={busy}>
      <form className="pm-modal" onSubmit={send}>
        <header><h2 id="project-dialog-title">Request changes</h2><button type="button" onClick={close} aria-label="Close">×</button></header>
        <div className="pm-form-body">
          {error && <p className="pm-alert" role="alert">{error}</p>}
          <label className="pm-field"><span>Add another day</span>
            <input type="date" max={move(today, -1)} value={extra} onChange={(e) => {
              setExtra(e.target.value);
              if (e.target.value && e.target.value < today) setDates((d) => [...new Set([...d, e.target.value])].sort());
            }} />
          </label>
          <div className="td-chips">
            {dates.map((d) => <button type="button" key={d} aria-label={'Remove ' + nice(d)} onClick={() => setDates(dates.filter((x) => x !== d))}>{nice(d)} ×</button>)}
          </div>
          <label className="pm-field"><span>Why do you need to change it?</span>
            <textarea required rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        </div>
        <footer><button type="button" onClick={close}>Cancel</button><button className="pm-primary" disabled={busy || !dates.length}>Send request</button></footer>
      </form>
    </ProjectDialog>
  );
}

function Workspace() {
  const { user } = useContext(AuthContext);
  const [params, setParams] = useSearchParams();
  const canReview = ['Admin', 'HR', 'Manager'].includes(user.role);
  const mine = !canReview || params.get('view') === 'mine';
  const [date, setDate] = useState(() => iso(new Date()));
  const [data, setData] = useState(null);
  const [rows, setRows] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async (signal) => {
    if (mine && !user.employeeId) return;
    const get = (path, query) => axios.get(path, { params: query, signal, fresh: true }).then((r) => r.data);
    const weekStart = move(date, -dayIndex(date));
    const [sheets, access, tasks, requests] = await Promise.all([
      get(url, { weekStart, employeeId: mine ? user.employeeId : undefined }),
      get(url + '/open'),
      mine ? get(apiBase + '/api/projects/my-tasks') : [],
      mine ? [] : get(url + '/requests'),
    ]);
    if (signal?.aborted) return;
    setData({ date, mine, sheets, access, tasks, requests });
    if (mine) setRows(dayRows(sheets[0], date).map(withKey));
  }, [date, mine, user.employeeId]);
  useEffect(() => {
    const c = new AbortController();
    setError('');
    setDirty(false);
    load(c.signal).catch((e) => !c.signal.aborted && setError(message(e)));
    return () => c.abort();
  }, [load]);
  useQuietRefresh(() => load().catch(() => {}), !dirty && !busy && !asking);

  const ready = data?.date === date && data?.mine === mine;
  const today = data?.access.today || iso(new Date());
  const unlocked = data?.access.unlocked.includes(date);
  const open = ready && (date === today || unlocked);
  const leave = () => !dirty || window.confirm('Discard unsaved changes?');
  const go = (value) => { if (value && value <= today && leave()) { setDate(value); setNotice(''); } };
  const change = (next) => { setRows(next); setDirty(true); setNotice(''); };
  const patch = (key, values) => change(rows.map((r) => (r.key === key ? { ...r, ...values } : r)));
  const total = rows.reduce((t, r) => t + (r.start || r.end ? hoursBetween(r.start, r.end) : Number(r.hours || 0)), 0);
  const tasks = (data?.tasks || []).filter((t) => t.status !== 'Completed' &&
    (!(t.historyOnly || t.plannedDates?.length) || (date >= t.startDate.slice(0, 10) && date <= t.dueDate.slice(0, 10))));

  async function run(fn, done) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
      setDirty(false);
      await load();
      setNotice(done);
    } catch (e) {
      setError(message(e));
    }
    setBusy(false);
  }
  const save = (e) => {
    e.preventDefault();
    run(() => axios.put(url + '/day', { date, revision: data.sheets[0]?.updatedAt || '', entries: rows }), 'Saved. Total ' + duration(total) + '.');
  };
  function decide(id, status) {
    const decisionNote = status === 'Rejected' ? window.prompt('Reason for rejection') : '';
    if (status === 'Rejected' && !decisionNote?.trim()) return;
    run(() => axios.put(url + '/requests/' + id, { status, decisionNote }), 'Decision saved.');
  }

  if (mine && !user.employeeId)
    return <section className="ts-pro"><h1>My timesheet</h1>{canReview ? <StaffProfile /> : <p>Ask HR to link your employee profile.</p>}</section>;
  const team = ready && !mine ? data.sheets.map((s) => ({ id: s._id, name: s.employeeId?.name || 'Employee', rows: dayRows(s, date) })).filter((s) => s.rows.length) : [];

  return (
    <section className="ts-pro td">
      <header className="ts-heading">
        <div>
          <h1>{mine ? 'My timesheet' : 'Team timesheets'}</h1>
          <p>{mine ? 'Add your start and end time. Each day stays open until midnight.' : 'See what your team did on a day.'}</p>
        </div>
        {canReview && (
          <div className="ts-tabs" aria-label="Timesheet view">
            {[[false, 'Team'], [true, 'Mine']].map(([own, label]) => (
              <button key={label} aria-pressed={mine === own} onClick={() => leave() && setParams(own ? { view: 'mine' } : {}, { replace: true })}>{label}</button>
            ))}
          </div>
        )}
      </header>
      <div className="td-nav">
        <button aria-label="Previous day" onClick={() => go(move(date, -1))}><ChevronLeft size={18} /></button>
        <input type="date" aria-label="Date" max={today} value={date} onChange={(e) => go(e.target.value)} />
        <button aria-label="Next day" disabled={date >= today} onClick={() => go(move(date, 1))}><ChevronRight size={18} /></button>
        <button disabled={date === today} onClick={() => go(today)}>Today</button>
        <strong>{nice(date)}</strong>
      </div>
      {error && <p className="ts-feedback ts-error" role="alert">{error}</p>}
      {notice && <p className="ts-feedback" role="status">{notice}</p>}
      {!ready && !error && <p role="status">Opening…</p>}

      {ready && mine && (
        <>
          <div className={open ? 'td-state open' : 'td-state'}>
            <span>{!open ? <><Lock size={15} /> This day is locked.</> : unlocked ? 'Opened by your manager’s approval.' : 'Open for entry until 11:59 PM today.'}</span>
            <button type="button" onClick={() => setAsking(true)}>Request changes to past days</button>
          </div>
          {open ? (
            <form onSubmit={save}>
              {rows.map((row) => {
                const known = tasks.some((t) => t._id === row.taskId);
                return (
                  <div className="td-card" key={row.key}>
                    <TimeRange start={row.start || ''} end={row.end || ''} required={!row.hours || Boolean(row.start)}
                      onChange={(start, end) => patch(row.key, { start, end })} />
                    <div className="td-work">
                      <select aria-label="Task" required value={row.other ? 'other' : row.taskId || ''} onChange={(e) => {
                        const t = tasks.find((x) => x._id === e.target.value);
                        patch(row.key, { other: e.target.value === 'other', taskId: t?._id, task: t?.title || '', project: t?.project || '' });
                      }}>
                        <option value="">Choose a task</option>
                        {row.taskId && !known && <option value={row.taskId}>{row.task}</option>}
                        {tasks.map((t) => <option key={t._id} value={t._id}>{t.project}: {t.title}</option>)}
                        <option value="other">Other work (type it)</option>
                      </select>
                      {row.other && <input aria-label="What did you work on?" placeholder="What did you work on?" required maxLength={160} value={row.task} onChange={(e) => patch(row.key, { task: e.target.value })} />}
                      <input aria-label="Notes" placeholder="Notes (optional)" maxLength={2000} value={row.notes || ''} onChange={(e) => patch(row.key, { notes: e.target.value })} />
                      <button type="button" aria-label="Remove entry" title="Remove entry" onClick={() => change(rows.filter((r) => r.key !== row.key))}><Trash2 size={16} /></button>
                    </div>
                  </div>
                );
              })}
              <button type="button" className="td-add" onClick={() => change([...rows, withKey({ start: rows.at(-1)?.end || '', end: '', task: '', project: '', notes: '' })])}><Plus size={16} /> Add time entry</button>
              <footer className="td-total">
                <strong>Day total: {duration(total)}<small>{billed(rows)}</small></strong>
                <button className="ts-primary" disabled={busy || !dirty}>Save day</button>
              </footer>
            </form>
          ) : (
            <div className="td-card">
              {rows.length ? <Entries rows={rows} /> : <p>No time logged on this day.</p>}
              <footer className="td-total"><strong>Day total: {duration(sum(rows))}<small>{billed(rows)}</small></strong></footer>
            </div>
          )}
          {data.access.requests.length > 0 && (
            <details className="td-card">
              <summary>My change requests ({data.access.requests.length})</summary>
              {data.access.requests.map((r) => (
                <p key={r._id}><b>{r.status}</b> for {r.dates.map(nice).join(', ')}. {r.reason}{r.decisionNote && ' (Manager: ' + r.decisionNote + ')'}</p>
              ))}
            </details>
          )}
        </>
      )}

      {ready && !mine && (
        <>
          {data.requests.map((r) => (
            <div className="td-card td-request" key={r._id}>
              <span><b>{r.employeeId?.name}</b> wants to change {r.dates.map(nice).join(', ')}<small>{r.reason}</small></span>
              <button className="ts-primary" disabled={busy} onClick={() => decide(r._id, 'Approved')}>Approve</button>
              <button disabled={busy} onClick={() => decide(r._id, 'Rejected')}>Reject</button>
            </div>
          ))}
          {!team.length && <p>No time logged by your team on this day.</p>}
          {team.map((person) => (
            <div className="td-card" key={person.id}>
              <header><h2>{person.name}</h2><strong>{duration(sum(person.rows))}<small>{billed(person.rows)}</small></strong></header>
              <Entries rows={person.rows} />
            </div>
          ))}
        </>
      )}
      {asking && <RequestDialog date={date} today={today} close={() => setAsking(false)}
        done={(text) => { setAsking(false); setNotice(text); load().catch((e) => setError(message(e))); }} />}
    </section>
  );
}

export default function TimesheetPage() {
  return (
    <ProtectedRoute roles={['Employee', 'HR', 'Manager', 'Admin']} modules={['Timesheets']}>
      <Workspace />
    </ProtectedRoute>
  );
}
