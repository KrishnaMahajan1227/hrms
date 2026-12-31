import { useCallback, useContext, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import { apiBase } from '../api';
import { AuthContext } from '../context/authContext';
import ProtectedRoute from '../components/ProtectedRoute';
import ProjectDialog from '../components/ProjectDialog';
import StaffProfile from '../components/StaffProfile';
import { TimeBox } from '../components/TimeRange';
import useQuietRefresh from '../components/useQuietRefresh';
import { duration, hoursBetween, timeLabel } from '../components/time';
import '../styles/TimesheetPage.css';
import '../styles/projects.css';
import '../styles/work.css';

const url = apiBase + '/api/timesheets';
const iso = (d) => d.toLocaleDateString('en-CA');
const move = (date, n) => { const d = new Date(date + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
const dayIndex = (date) => (new Date(date + 'T12:00:00').getDay() + 6) % 7;
const nice = (date) => new Date(date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
const message = (e) => e.response?.data?.message || e.message || 'Something went wrong.';
// Same rule as the server: breaks are listed but not counted.
const isBreak = (r) => Boolean(r.isBreak) || (!r.taskId && /^\s*(lunch|short|tea)[\s-]*break\s*$/i.test(r.task || ''));
const total = (rows) => rows.reduce((t, r) => t + Number(r.hours || 0), 0);
const sum = (rows) => total(rows.filter((r) => !isBreak(r)));
const rest = (rows) => total(rows.filter(isBreak));
const cut = (r) => (!isBreak(r) && r.start ? Math.max(0, hoursBetween(r.start, r.end) - r.hours) : 0);
// The next entry starts where the last typed one ended, or else at the punch-in.
const nextStart = (rows, punch) => {
  const end = rows.filter((r) => !r.auto).at(-1)?.end;
  return end ? (end === '00:00' ? '' : end) : punch?.clockIn || '';
};
const BREAK = '__break';
const dayRows = (sheet, date) => (sheet?.entries || [])
  .filter((e) => e.day === dayIndex(date) && (e.hours > 0 || e.task || e.notes))
  .sort((a, b) => (a.start || '').localeCompare(b.start || ''));
const billed = (rows) => rows.some((r) => r.billedHours != null) ? 'Billable ' + duration(rows.reduce((t, r) => t + (r.billedHours || 0), 0)) : '';
// project: null means "not chosen yet", so it is filled in for the person.
const blank = (start = '') => ({ start, end: '', taskId: '', task: '', project: null, notes: '', other: false, isBreak: false });
const OTHER = '__other';
const short = (date) => new Date(date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const same = (a, b) => a && b && a.start === b.start && a.taskId === b.taskId && a.task === b.task && a.hours === b.hours;

const byProject = (list) => {
  const groups = new Map();
  for (const t of list) {
    if (!groups.has(t.project)) groups.set(t.project, []);
    groups.get(t.project).push(t);
  }
  return [...groups];
};

// One picker for everything: every assigned task under its project, other work, or a break.
function EntryForm({ form, set, tasks, busy, editing, cancel, submit }) {
  const only = !form.taskId && !form.other && !form.task && !form.isBreak && tasks.length === 1 ? tasks[0]._id : '';
  const taskId = form.taskId || only;
  const chosen = tasks.find((t) => t._id === taskId);
  const groups = byProject(tasks);
  // A saved entry can name a project that has no open task now.
  if (form.other && form.project && !groups.some(([p]) => p === form.project)) groups.push([form.project, []]);
  const value = form.isBreak ? 'b' : taskId ? 't:' + taskId : form.other ? (form.project ? 'n:' + form.project : 'o') : '';
  const unavailable = Boolean(taskId && !chosen);
  const hours = hoursBetween(form.start, form.end);
  const choose = (v) => {
    if (v === 'b') set({ isBreak: true, other: false, project: null, taskId: '', task: 'Lunch break' });
    else if (v === 'o' || v.startsWith('n:')) set({ isBreak: false, other: true, project: v === 'o' ? '' : v.slice(2), taskId: '', task: '' });
    else {
      const t = tasks.find((x) => x._id === v.slice(2));
      set({ isBreak: false, other: false, project: t?.project ?? null, taskId: t?._id || '', task: t?.title || '' });
    }
  };
  const send = (e) => {
    e.preventDefault();
    const time = { start: form.start, end: form.end, notes: form.notes, hours };
    if (form.isBreak) submit({ ...time, isBreak: true, project: 'Break', taskId: '', task: form.task });
    else if (form.other) submit({ ...time, project: form.project || '', taskId: '', task: form.task });
    else submit({ ...time, project: chosen?.project || form.project || '', taskId, task: chosen?.title || form.task });
  };
  return (
    <form className="wk-entry" onSubmit={send}>
      <label className="wk-field grow"><span>{editing ? 'Edit entry' : 'Task'}</span>
        <select required value={value} onChange={(e) => choose(e.target.value)}>
          <option value="">Choose a task</option>
          {unavailable && <option disabled value={'t:' + taskId}>{form.task} (no longer assigned)</option>}
          {groups.map(([project, list]) => (
            <optgroup key={project} label={project}>
              {list.map((t) => <option key={t._id} value={'t:' + t._id}>{t.title}</option>)}
              <option value={'n:' + project}>Other work in {project}</option>
            </optgroup>
          ))}
          <optgroup label="Not a project task">
            <option value="o">Other work</option>
            <option value="b">Break (not counted)</option>
          </optgroup>
        </select>
      </label>
      {unavailable && <small>Choose a currently assigned task to log time. Your saved hours are still on your timesheet.</small>}
      {form.isBreak && (
        <label className="wk-field"><span>Break type</span>
          <select value={form.task} onChange={(e) => set({ task: e.target.value })}>
            {[...new Set(['Lunch break', 'Short break', form.task])].map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>
      )}
      {!form.isBreak && form.other && (
        <label className="wk-field grow"><span>What did you work on?</span>
          <input required maxLength={160} value={form.task} onChange={(e) => set({ task: e.target.value })} />
        </label>
      )}
      <TimeBox label="Start" placeholder="10:00 AM" required value={form.start} onChange={(start) => set({ start })} />
      <TimeBox label="End" placeholder="7:00 PM" required value={form.end} after={form.start} onChange={(end) => set({ end })} />
      <div className="wk-field fit"><span>Duration</span><output>{form.start && form.end && !hours ? 'Check end' : duration(hours)}</output></div>
      <label className="wk-field notes"><span>Notes</span>
        <input maxLength={2000} placeholder="Optional" value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
      </label>
      <div className="wk-entry-actions">
        {editing && <button type="button" onClick={cancel}>Cancel</button>}
        <button className="wk-primary" disabled={busy || unavailable}>{editing ? 'Save' : 'Add entry'}</button>
      </div>
    </form>
  );
}

function EntryTable({ rows, edit, remove, busy, editing }) {
  return (
    <div className="wk-scroll">
      <table className="wk-table wk-log">
        <thead><tr><th>Time</th><th>Task</th><th>Duration</th>{edit && <th><span className="visually-hidden">Actions</span></th>}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={[isBreak(r) && 'break', editing && same(r, editing) && 'editing'].filter(Boolean).join(' ') || undefined}>
              <td data-label="Time" className="wk-num">{r.start ? timeLabel(r.start) + ' – ' + timeLabel(r.end) : 'No time'}</td>
              <td className="wk-name"><b>{r.task || 'Work'}</b>
                <small>{[isBreak(r) ? 'Break' : r.project || 'Other work', r.notes, r.auto && 'From punch'].filter(Boolean).join(' · ')}</small></td>
              <td data-label="Duration" className="wk-num"><b>{duration(r.hours)}</b>
                {isBreak(r) && <small>Not counted</small>}{cut(r) > 0.005 && <small>{duration(cut(r))} break removed</small>}</td>
              {edit && (
                <td className="wk-actions">{!r.auto && (
                  <>
                    <button type="button" className="icon" disabled={busy} aria-label={'Edit ' + r.task} title="Edit" onClick={() => edit(r)}><Pencil size={15} /></button>
                    <button type="button" className="icon" disabled={busy} aria-label={'Delete ' + r.task} title="Delete" onClick={() => remove(r)}><Trash2 size={15} /></button>
                  </>
                )}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Open tasks grouped by project, so twenty tasks stay readable.
function AssignedTasks({ tasks, week, add, finish, busy }) {
  const [query, setQuery] = useState('');
  const [closed, setClosed] = useState({});
  const list = tasks.filter((t) => (t.title + ' ' + t.project).toLowerCase().includes(query.trim().toLowerCase()));
  const hoursOf = (id) => total((week?.entries || []).filter((e) => e.taskId === id));
  return (
    <div className="wk-card">
      <div className="wk-toolbar">
        <h2>My assigned tasks <span>{tasks.length}</span></h2>
        {tasks.length > 5 && <input type="search" aria-label="Search assigned tasks" placeholder="Search tasks or projects" value={query} onChange={(e) => setQuery(e.target.value)} />}
      </div>
      <div className="wk-scroll">
        <table className="wk-table wk-assigned">
          <thead><tr><th>Task</th><th>Status</th><th>Progress</th><th>My week</th><th>Task total</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
          {byProject(list).map(([project, rows]) => {
            const shut = closed[project] && !query;
            return (
              <tbody key={project}>
                <tr className="wk-group"><th colSpan={6} scope="rowgroup"><div>
                  <button aria-expanded={!shut} onClick={() => setClosed((c) => ({ ...c, [project]: !c[project] }))}>
                    {shut ? <ChevronRight size={16} /> : <ChevronDown size={16} />} {project} <span>{rows.length}</span>
                  </button>
                </div></th></tr>
                {!shut && rows.map((t) => (
                  <tr key={t._id}>
                    <td className="wk-name"><b>{t.title}</b></td>
                    <td data-label="Status"><span className="wk-badge" data-v={t.status}>{t.status}</span></td>
                    <td data-label="Progress"><span className="wk-bar"><progress max="100" value={t.progress} />{t.progress}%</span></td>
                    <td data-label="My week" className="wk-num">{duration(hoursOf(t._id))}</td>
                    <td data-label="Task total" className="wk-num">{duration(t.actualHours)}{t.estimatedHours > 0 && <em> / {t.estimatedHours}h</em>}</td>
                    <td className="wk-actions">
                      {add && <button type="button" disabled={busy} onClick={() => add(t)}><Plus size={14} /> Add time</button>}
                      <button type="button" className="icon" disabled={busy} title="Mark done" aria-label={'Mark ' + t.title + ' done'} onClick={() => finish(t)}><Check size={15} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            );
          })}
        </table>
      </div>
      {!list.length && <p className="wk-empty">{tasks.length ? 'No task matches your search.' : 'No open tasks are assigned to you.'}</p>}
    </div>
  );
}

function TeamTable({ people, date }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState({});
  const list = people.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="wk-card">
      <div className="wk-toolbar">
        <h2>Team <span>{people.length}</span></h2>
        <input type="search" aria-label="Find a person" placeholder="Search people" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="wk-scroll">
        <table className="wk-table wk-team-table">
          <thead><tr><th>Employee</th><th>{short(date)}</th><th>Week</th><th>Open tasks</th></tr></thead>
          {list.map((p) => (
            <tbody key={p.id}>
              <tr>
                <td className="wk-name">
                  <button className="wk-link" aria-expanded={!!open[p.id]} onClick={() => setOpen((o) => ({ ...o, [p.id]: !o[p.id] }))}>
                    {open[p.id] ? <ChevronDown size={16} /> : <ChevronRight size={16} />} {p.name}
                  </button>
                  {billed(p.rows || []) && <small>{billed(p.rows)}</small>}
                </td>
                <td data-label={short(date)} className="wk-num">{sum(p.rows || []) > 0 ? <b>{duration(sum(p.rows))}</b> : <span className="wk-badge" data-v="Behind">Not logged</span>}</td>
                <td data-label="Week" className="wk-num">{duration(p.sheet?.totalHours || 0)}</td>
                <td data-label="Open tasks" className="wk-num">{p.tasks.length}</td>
              </tr>
              {open[p.id] && (
                <tr className="wk-detail"><td colSpan={4}>
                  {p.rows?.length ? <EntryTable rows={p.rows} /> : <p className="wk-empty">No time logged on this day.</p>}
                  {p.tasks.length > 0 && (
                    <ul>
                      {p.tasks.map((t) => (
                        <li key={t._id}><span><b>{t.title}</b><small>{t.project}</small></span>
                          <span className="wk-badge" data-v={t.status}>{t.status}</span>
                          <span className="wk-num">{duration(total((p.sheet?.entries || []).filter((e) => e.taskId === t._id)))} this week</span></li>
                      ))}
                    </ul>
                  )}
                </td></tr>
              )}
            </tbody>
          ))}
        </table>
      </div>
      {!list.length && <p className="wk-empty">{people.length ? 'Nobody matches your search.' : 'No time logged and no open tasks in your team.'}</p>}
    </div>
  );
}

function RequestDialog({ date, initial, today, close, done }) {
  const past = date < today ? date : move(today, -1);
  const [dates, setDates] = useState(initial.length ? initial : [past]);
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
        <header><h2 id="project-dialog-title">Regularise timesheet</h2><button type="button" onClick={close} aria-label="Close">×</button></header>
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
  const [form, setForm] = useState(blank());
  const [editing, setEditing] = useState(null);
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async (signal) => {
    if (mine && !user.employeeId) return;
    const get = (path, query) => axios.get(path, { params: query, signal, fresh: true }).then((r) => r.data);
    const weekStart = move(date, -dayIndex(date));
    const [sheets, access, tasks, requests, assigned] = await Promise.all([
      get(url, { weekStart, employeeId: mine ? user.employeeId : undefined }),
      get(url + '/open', mine ? { date } : undefined),
      mine ? get(apiBase + '/api/projects/my-tasks') : [],
      canReview ? get(url + '/requests') : [],
      mine ? [] : get(url + '/assigned'),
    ]);
    if (signal?.aborted) return;
    setData({ date, mine, sheets, access, tasks, requests, assigned });
    // Start the next entry where the last one ended, unless something is already typed.
    const start = mine ? nextStart(dayRows(sheets[0], date), access.punch) : '';
    setForm((f) => (f.start || f.task ? f : blank(start)));
  }, [date, mine, canReview, user.employeeId]);
  useEffect(() => {
    const c = new AbortController();
    setError('');
    setEditing(null);
    setForm(blank());
    load(c.signal).catch((e) => !c.signal.aborted && setError(message(e)));
    return () => c.abort();
  }, [load]);
  useQuietRefresh(() => load().catch(() => {}), !editing && !busy && !asking);

  const ready = data?.date === date && data?.mine === mine;
  const today = data?.access.today || iso(new Date());
  const unlocked = data?.access.unlocked.includes(date);
  const week = ready && mine ? data.sheets[0] : null;
  const monday = move(date,-dayIndex(date));
  const rows = ready && mine ? dayRows(data.sheets[0], date) : [];
  const weeklyLock = week?.status==='Pending' || (week?.status==='Approved' && date===today && rows.some(r=>!isBreak(r)));
  const open = ready && !weeklyLock && (date === today || unlocked);
  const go = (value) => { if (value && value <= today) { setDate(value); setNotice(''); } };
  const set = (values) => { setForm((f) => ({ ...f, ...values })); setNotice(''); };
  // Every assigned task can be picked. A finished one stays for the days up to when it was finished.
  const tasks = (data?.tasks || []).filter((t) => t.status !== 'Completed' || iso(new Date(t.updatedAt)) >= date);
  const assigned = (data?.tasks || []).filter((t) => t.status !== 'Completed');
  const pending = data?.requests || [];
  const waiting = (data?.access.requests || []).filter((r) => r.status === 'Pending').flatMap((r) => r.dates);
  const opened = data?.access.unlocked || [];
  const punch = ready ? data.access.punch : null;
  const weekDays = Array.from({ length: 7 }, (_, i) => move(monday, i));
  const jump = (days) => { const next = move(date, days); go(next > today ? today : next); };

  async function run(fn, done) {
    setBusy(true);
    setError('');
    setNotice('');
    let ok = false;
    try {
      await fn();
      ok = true;
      await load();
      setNotice(done);
    } catch (e) {
      setError(message(e));
    }
    setBusy(false);
    return ok;
  }
  // Every add, edit and delete is saved straight away.
  const store = (entries, done) => run(() => axios.put(url + '/day', { date, revision: data.sheets[0]?.updatedAt || '', entries }), done);
  const reset = (list) => { setEditing(null); setForm(blank(nextStart(list, punch))); setRound((n) => n + 1); };
  async function submit(entry) {
    if (!entry.hours) { setError('Enter a start time and a later end time.'); return; }
    const next = [...rows.filter((r) => !same(r, editing)), entry].sort((a, b) => (a.start || '').localeCompare(b.start || ''));
    if (!await store(next, editing ? 'Entry updated.' : 'Entry added.')) return;
    reset(next);
  }
  const edit = (r) => {
    setEditing(r);
    setForm({ ...blank(), ...r, start: r.start || '', end: r.end || '', taskId: r.taskId || '', project: isBreak(r) ? null : r.project || '', notes: r.notes || '', isBreak: isBreak(r), other: !r.taskId && !isBreak(r) });
    setRound((n) => n + 1);
  };
  function pick(t) {
    set({ project: t.project, taskId: t._id, task: t.title, other: false, isBreak: false });
    document.querySelector('.wk-entry')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function finish(t) {
    if (window.confirm('Mark "' + t.title + '" as completed?'))
      run(() => axios.patch(apiBase + '/api/projects/tasks/' + t._id + '/status', { status: 'Completed' }), 'Task completed. Project progress updated.');
  }
  async function remove(r) {
    if (!window.confirm('Delete this time entry?')) return;
    const next = rows.filter((x) => x !== r);
    if (await store(next, 'Entry deleted.')) reset(next);
  }
  function sendWeek() {
    const withdraw=week.status==='Pending';
    const label=short(monday)+' – '+short(move(monday,6));
    if(!window.confirm((withdraw?'Withdraw the submitted week':'Submit '+duration(week.totalHours)+' for approval')+' ('+label+')?')) return;
    run(()=>axios.post(url+'/'+week._id+'/submit',{withdraw,revision:week.updatedAt}),
      withdraw?'Week returned to draft.':'Week submitted to your reviewer.');
  }
  function decide(id, status) {
    const decisionNote = status === 'Rejected' ? window.prompt('Reason for rejection') : '';
    if (status === 'Rejected' && !decisionNote?.trim()) return;
    run(() => axios.put(url + '/requests/' + id, { status, decisionNote }), 'Decision saved.');
  }

  if (mine && !user.employeeId)
    return <section className="ts-pro"><h1>My timesheet</h1>{canReview ? <StaffProfile /> : <p>Ask HR to link your employee profile.</p>}</section>;
  // Everyone who logged time on this day or has an open task.
  const people = new Map();
  if (ready && !mine) {
    for (const t of data.assigned) {
      if (!people.has(t.employeeId)) people.set(t.employeeId, { id: t.employeeId, name: t.name, rows: [], tasks: [] });
      people.get(t.employeeId).tasks.push(t);
    }
    for (const s of data.sheets) {
      const id = s.employeeId?._id || s._id;
      const person = people.get(id) || { id, name: s.employeeId?.name || 'Employee', tasks: [] };
      Object.assign(person, { sheet: s, rows: dayRows(s, date) });
      if (person.rows.length || person.tasks.length) people.set(id, person);
    }
  }
  const team = [...people.values()].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <section className="ts-pro wk">
      <header className="wk-title">
        <div>
          <h1>{mine ? 'My timesheet' : 'Team timesheets'}</h1>
          <p>{short(monday)} – {short(move(monday, 6))}</p>
        </div>
        <div className="wk-title-actions">
          {canReview && (
            <div className="wk-seg" aria-label="Timesheet view">
              {[[false, 'Team'], [true, 'Mine']].map(([own, label]) => (
                <button key={label} aria-pressed={mine === own} onClick={() => setParams(own ? { view: 'mine' } : {}, { replace: true })}>{label}</button>
              ))}
            </div>
          )}
          {!mine && <Link className="wk-button" to="/approvals?kind=sheets">Review &amp; bulk approve</Link>}
          {mine && <button onClick={() => setAsking([])}>Regularise past days</button>}
        </div>
      </header>

      <div className="wk-card">
        <div className="wk-datebar">
          <button className="icon" aria-label="Previous week" onClick={() => jump(-7)}><ChevronLeft size={18} /></button>
          <button className="icon" aria-label="Next week" disabled={move(monday, 7) > today} onClick={() => jump(7)}><ChevronRight size={18} /></button>
          <input type="date" aria-label="Date" max={today} value={date} onChange={(e) => go(e.target.value)} />
          {date !== today && <button onClick={() => go(today)}>Today</button>}
          {ready && mine && (
            <div className="wk-week-status">
              <span>Week total <b>{duration(week?.totalHours || 0)}</b></span>
              {week && week.totalHours > 0 && <span className="wk-badge" data-v={week.status}>{week.status === 'Pending' ? 'Awaiting approval' : week.status}</span>}
              {week && week.totalHours > 0 && week.status !== 'Approved' && (
                <button className={weeklyLock ? '' : 'wk-primary'} onClick={sendWeek} disabled={busy || !!editing}>
                  {weeklyLock ? 'Withdraw' : week.status === 'Rejected' ? 'Resubmit week' : 'Submit week'}
                </button>
              )}
            </div>
          )}
        </div>
        <div className="wk-days">
          {weekDays.map((d) => {
            const logged = ready && mine ? sum(dayRows(data.sheets[0], d)) : 0;
            return (
              <button key={d} aria-pressed={d === date} disabled={d > today} onClick={() => go(d)}>
                <small>{new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short' })}</small>
                <strong>{Number(d.slice(8))}</strong>
                {mine && <span className={logged ? 'has' : ''}>{d > today ? '' : logged ? duration(logged) : '–'}</span>}
              </button>
            );
          })}
        </div>
        {ready && mine && week?.rejectReason && <p className="wk-note warn">Reviewer feedback: {week.rejectReason}</p>}
        {ready && mine && week?.status === 'Approved' && <p className="wk-note">{open ? 'Saving new work returns this week to draft. Submit it again for approval.' : 'To correct a past day, request regularisation and resubmit after editing.'}</p>}
      </div>

      {error && <p className="ts-feedback ts-error" role="alert">{error}</p>}
      {notice && <p className="ts-feedback" role="status">{notice}</p>}
      {!ready && !error && <p role="status">Opening…</p>}

      {ready && mine && (
        <>
          {canReview && pending.length > 0 && (
            <div className="wk-alert">
              <b>{pending.length} regularisation request{pending.length > 1 ? 's' : ''} waiting for you</b>
              <button onClick={() => setParams({}, { replace: true })}>Review now</button>
            </div>
          )}
          {opened.length > 0 && (
            <div className="wk-alert ok"><b>Approved. Fill within 24 hours:</b>
              {opened.map((d) => <button key={d} onClick={() => go(d)}>{short(d)}</button>)}
            </div>
          )}
          {waiting.length > 0 && <p className="wk-note">Waiting for manager: {waiting.map(short).join(', ')}</p>}

          <div className="wk-card">
            <div className="wk-toolbar">
              <div>
                <h2>{date === today ? 'Today, ' : ''}{short(date)}</h2>
                <p>{[punch && 'Punch in ' + timeLabel(punch.clockIn), punch?.clockOut && 'out ' + timeLabel(punch.clockOut),
                  punch?.onBreak && punch.onBreak.name + ' since ' + timeLabel(punch.onBreak.start), rest(rows) > 0 && 'Break ' + duration(rest(rows)), billed(rows)].filter(Boolean).join(' · ')}</p>
              </div>
              <span className={open ? 'wk-badge' : 'wk-badge locked'} data-v={open ? 'On track' : ''}>
                {!open ? <><Lock size={12} /> Locked</> : unlocked ? 'Opened by approval' : 'Open till 11:59 PM'}
              </span>
              <span className="wk-total">Work total <b>{duration(sum(rows))}</b></span>
            </div>
            {rows.length > 0 && <EntryTable rows={rows} edit={open ? edit : null} remove={remove} busy={busy || Boolean(editing)} editing={editing} />}
            {!rows.length && <p className="wk-empty">{open ? 'No time logged yet. Add your first entry below.' : 'No time was logged on this day.'}</p>}
            {open && <EntryForm key={round} form={form} set={set} tasks={tasks} busy={busy} editing={editing} cancel={() => reset(rows)} submit={submit} />}
          </div>

          <AssignedTasks tasks={assigned} week={week} add={open && !editing ? pick : null} finish={finish} busy={busy} />

          {data.access.requests.length > 0 && (
            <details className="wk-card pad">
              <summary>My regularisation requests ({data.access.requests.length})</summary>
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
            <div className="wk-alert" key={r._id}>
              <span><b>{r.employeeId?.name}</b> wants to change {r.dates.map(nice).join(', ')}<small>{r.reason}</small></span>
              <button className="wk-primary" disabled={busy} onClick={() => decide(r._id, 'Approved')}>Approve</button>
              <button disabled={busy} onClick={() => decide(r._id, 'Rejected')}>Reject</button>
            </div>
          ))}
          <TeamTable people={team} date={date} />
        </>
      )}
      {asking && <RequestDialog initial={asking} date={date} today={today} close={() => setAsking(null)}
        done={(text) => { setAsking(null); setNotice(text); load().catch((e) => setError(message(e))); }} />}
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
