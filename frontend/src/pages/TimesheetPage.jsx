import { Fragment, useCallback, useContext, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { ChevronLeft, ChevronRight, Lock, Pencil, Trash2 } from 'lucide-react';
import { apiBase } from '../api';
import { AuthContext } from '../context/authContext';
import ProtectedRoute from '../components/ProtectedRoute';
import ProjectDialog from '../components/ProjectDialog';
import StaffProfile from '../components/StaffProfile';
import { TimeBox } from '../components/TimeRange';
import TimesheetReports from '../components/TimesheetReports';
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

function EntryRow({ form, set, tasks, fallback, busy, editing, cancel, submit }) {
  const project = form.project ?? fallback;
  const list = tasks.filter((t) => t.project === project);
  const taskId = form.taskId || (!form.other && !form.task && list.length === 1 ? list[0]._id : '');
  const chosen = tasks.find((t) => t._id === taskId);
  const other = form.other || project === '';
  const projects = [...new Set([...tasks.map((t) => t.project), ...(project ? [project] : [])])];
  const hours = hoursBetween(form.start, form.end);
  const send = (e) => {
    e.preventDefault();
    if (!form.isBreak && !form.notes.trim()) { e.currentTarget.querySelector('.td-note').setCustomValidity('Write what you did'); e.currentTarget.reportValidity(); return; }
    if (form.isBreak) {
      submit({ start: form.start, end: form.end, notes: form.notes, hours, isBreak: true, project: 'Break', taskId: '', task: form.task });
      return;
    }
    submit({ start: form.start, end: form.end, notes: form.notes, hours, project,
      taskId: other ? '' : taskId, task: other ? form.task : chosen?.title || form.task });
  };
  return (
    <form className="td-row td-input" onSubmit={send}>
      <label className="td-cell"><span>Project</span>
        <select value={form.isBreak ? BREAK : project || OTHER} onChange={(e) => {
          const v = e.target.value;
          set(v === BREAK ? { isBreak: true, project: null, taskId: '', task: 'Lunch break', other: false }
            : { isBreak: false, project: v === OTHER ? '' : v, taskId: '', task: '', other: v === OTHER });
        }}>
          {projects.map((p) => <option key={p}>{p}</option>)}
          <option value={OTHER}>Other work</option>
          <option value={BREAK}>Break (not counted)</option>
        </select>
      </label>
      <div className="td-cell"><span>Task</span>
        {form.isBreak && (
          <select aria-label="Break type" value={form.task} onChange={(e) => set({ task: e.target.value })}>
            {[...new Set(['Lunch break', 'Short break', form.task])].map((t) => <option key={t}>{t}</option>)}
          </select>
        )}
        {!form.isBreak && project !== '' && (
          <select aria-label="Task" required value={other ? OTHER : taskId}
            onChange={(e) => set(e.target.value === OTHER ? { project, other: true, taskId: '', task: '' } : { project, other: false, taskId: e.target.value, task: tasks.find((t) => t._id === e.target.value)?.title || '' })}>
            <option value="">Choose a task</option>
            {taskId && !list.some((t) => t._id === taskId) && <option value={taskId}>{form.task}</option>}
            {list.map((t) => <option key={t._id} value={t._id}>{t.title}</option>)}
            <option value={OTHER}>Not in the list (type it)</option>
          </select>
        )}
        {!form.isBreak && other && <input aria-label="Work name" required maxLength={160} placeholder="What did you work on?" value={form.task} onChange={(e) => set({ project, task: e.target.value })} />}
      </div>
      <TimeBox label="Start" placeholder="10:00 AM" required value={form.start} onChange={(start) => set({ start })} />
      <TimeBox label="End" placeholder="7:00 PM" required value={form.end} after={form.start} onChange={(end) => set({ end })} />
      <div className="td-cell"><span>Hours</span><output>{form.start && form.end && !hours ? 'Check end' : duration(hours)}</output>{form.isBreak && <small>Not counted</small>}</div>
      <div className="td-acts">
        <button className="td-primary" disabled={busy}>{editing ? 'Save' : 'Add'}</button>
        {editing && <button type="button" onClick={cancel}>Cancel</button>}
      </div>
      <input className="td-note" aria-label="Notes" maxLength={2000} placeholder="Notes (required): what did you do?" required={!form.isBreak} value={form.notes} onChange={(e) => { e.target.setCustomValidity(''); set({ notes: e.target.value }); }} />
    </form>
  );
}

function Entries({ rows }) {
  return (
    <ul className="td-list">
      {rows.map((r, i) => (
        <li key={i}>
          <div className="td-when"><b>{r.start ? timeLabel(r.start) : 'No time'}</b>{r.start && <small>to {timeLabel(r.end)}</small>}</div>
          <div className="td-what"><b>{r.task || 'Work'}</b><small>{[r.project, r.notes].filter(Boolean).join(' · ')}</small></div>
          <strong>{duration(r.hours)}{isBreak(r) && <small> not counted</small>}</strong>
        </li>
      ))}
    </ul>
  );
}

function SavedRow({ r, edit, remove, busy }) {
  return (
    <div className="td-row">
      <div className="td-cell"><span>Project</span>{isBreak(r) ? 'Break' : r.project || 'Other work'}</div>
      <div className="td-cell"><span>Task</span><b>{r.task || 'Work'}</b>{r.notes && <small>{r.notes}</small>}</div>
      <div className="td-cell"><span>Start</span>{r.start ? timeLabel(r.start) : 'Not given'}</div>
      <div className="td-cell"><span>End</span>{r.end ? timeLabel(r.end) : 'Not given'}</div>
      <div className="td-cell"><span>Hours</span><b>{duration(r.hours)}</b>
        {isBreak(r) && <small>Not counted</small>}{cut(r) > 0.005 && <small>{duration(cut(r))} break removed</small>}
      </div>
      {r.auto && <div className="td-acts"><small>From punch</small></div>}
      {edit && !r.auto && (
        <div className="td-acts">
          <button type="button" disabled={busy} aria-label={'Edit ' + r.task} title="Edit" onClick={() => edit(r)}><Pencil size={16} /></button>
          <button type="button" disabled={busy} aria-label={'Delete ' + r.task} title="Delete" onClick={() => remove(r)}><Trash2 size={16} /></button>
        </div>
      )}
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
  const canReview = ['Admin', 'Manager'].includes(user.role);
  const mine = !canReview || params.get('view') === 'mine';
  const reports = canReview && params.get('view') === 'reports';
  const [date, setDate] = useState(() => iso(new Date()));
  const [data, setData] = useState(null);
  const [form, setForm] = useState(blank());
  const [editing, setEditing] = useState(null);
  const [stored, remember] = useState(() => { try { return localStorage.getItem('ts-project') || ''; } catch { return ''; } });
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
  // Hours of each task in the week on screen.
  const weekHours = (sheet, taskId) => total((sheet?.entries || []).filter((e) => e.taskId === taskId));

  const names = tasks.map((t) => t.project);
  const fallback = [rows.at(-1)?.project, stored].find((p) => names.includes(p)) || names[0] || '';
  const pending = data?.requests || [];
  const waiting = (data?.access.requests || []).filter((r) => r.status === 'Pending').flatMap((r) => r.dates);
  const opened = data?.access.unlocked || [];
  const punch = ready ? data.access.punch : null;
  const inputRow = <EntryRow key={round} form={form} set={set} tasks={tasks} fallback={fallback} busy={busy} editing={editing} cancel={() => reset(rows)} submit={submit} />;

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
    if (!entry.isBreak) {
      remember(entry.project);
      try { localStorage.setItem('ts-project', entry.project); } catch { /* the default simply is not remembered */ }
    }
    reset(next);
  }
  const edit = (r) => {
    setEditing(r);
    setForm({ ...blank(), ...r, start: r.start || '', end: r.end || '', taskId: r.taskId || '', project: isBreak(r) ? null : r.project || '', notes: r.notes || '', isBreak: isBreak(r), other: !r.taskId && !isBreak(r) });
    setRound((n) => n + 1);
  };
  function pick(t) {
    set({ project: t.project, taskId: t._id, task: t.title, other: false, isBreak: false });
    document.querySelector('.td-input')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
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
    <section className="ts-pro td">
      <header className="td-head">
        <h1>{reports ? 'Timesheet reports' : mine ? 'My timesheet' : 'Team timesheets'}</h1>
        {canReview && (
          <div className="ts-tabs" aria-label="Timesheet view">
            {[['', 'Team'], ['mine', 'Mine'], ['reports', 'Reports']].map(([view, label]) => (
              <button key={label} aria-pressed={(reports ? 'reports' : mine ? 'mine' : '') === view} onClick={() => setParams(view ? { view } : {}, { replace: true })}>{label}</button>
            ))}
          </div>
        )}
      </header>
      {reports ? <TimesheetReports /> : <>
      <div className="td-nav">
        <button aria-label="Previous day" onClick={() => go(move(date, -1))}><ChevronLeft size={18} /></button>
        <div>
          <strong>{date === today ? 'Today' : nice(date).split(',')[0]}</strong>
          <input type="date" aria-label="Date" max={today} value={date} onChange={(e) => go(e.target.value)} />
        </div>
        <button aria-label="Next day" disabled={date >= today} onClick={() => go(move(date, 1))}><ChevronRight size={18} /></button>
        {date !== today && <button onClick={() => go(today)}>Go to today</button>}
        {ready && mine && <span className={open ? 'td-pill open' : 'td-pill'}>{!open ? <><Lock size={13} /> Locked</> : unlocked ? 'Opened by approval' : 'Open till 11:59 PM'}</span>}
        {mine && <button className="td-regular" onClick={() => setAsking([])}>Regularise past days</button>}
      </div>
      {error && <p className="ts-feedback ts-error" role="alert">{error}</p>}
      {notice && <p className="ts-feedback" role="status">{notice}</p>}
      {!ready && !error && <p role="status">Opening…</p>}

      {ready && mine && (
        <>
          {canReview && pending.length > 0 && (
            <div className="td-alert">
              <b>{pending.length} regularisation request{pending.length > 1 ? 's' : ''} waiting for you</b>
              <button onClick={() => setParams({}, { replace: true })}>Review now</button>
            </div>
          )}
          {week && week.totalHours>0 && <section className="td-week-status">
            <div><small>Week of {short(monday)} – {short(move(monday,6))}</small>
              <strong>{duration(week.totalHours)} <span>{week.status==='Pending'?'Awaiting approval':week.status}</span></strong>
              {week.rejectReason&&<p>Reviewer feedback · {week.rejectReason}</p>}
              {week.status==='Approved' && <p>{open?'Saving new work returns this week to draft. Submit it again for approval.':'To correct a past day, request regularisation and resubmit after editing.'}</p>}
            </div>
            {week.status!=='Approved'&&<button className={weeklyLock?'':'td-primary'} onClick={sendWeek} disabled={busy||!!editing}>
              {weeklyLock?'Withdraw submission':week.status==='Rejected'?'Resubmit week':'Submit week'}</button>}
          </section>}
          {opened.length > 0 && (
            <div className="td-alert ok"><b>Approved. Fill within 24 hours:</b>
              {opened.map((d) => <button key={d} onClick={() => go(d)}>{short(d)}</button>)}
            </div>
          )}
          {waiting.length > 0 && <p className="td-waiting">Waiting for manager: {waiting.map(short).join(', ')}</p>}
          <div className="td-card td-sheet">
            <header><h2>{date === today ? 'Today' : nice(date)}</h2><span>{rest(rows) > 0 && <small>Break {duration(rest(rows))} · </small>}Work total <strong>{duration(sum(rows))}</strong></span></header>
            {punch && (
              <p className="td-waiting">Punch in {timeLabel(punch.clockIn)}{punch.clockOut && ' · Punch out ' + timeLabel(punch.clockOut)}
                {punch.onBreak && ' · ' + punch.onBreak.name + ' running since ' + timeLabel(punch.onBreak.start)}</p>
            )}
            {billed(rows) && <small>{billed(rows)}</small>}
            {(rows.length > 0 || open) && (
              <div className="td-row td-titles" aria-hidden="true"><span>Project</span><span>Task</span><span>Start</span><span>End</span><span>Hours</span><span /></div>
            )}
            {rows.map((r, i) => open && same(r, editing)
              ? <Fragment key={i}>{inputRow}</Fragment>
              : <SavedRow key={i} r={r} busy={busy || Boolean(editing)} edit={open ? edit : null} remove={remove} />)}
            {open && !editing && inputRow}
            {!open && !rows.length && <p className="td-empty">No time was logged on this day.</p>}
          </div>
          <div className="td-card">
            <header><h2>My assigned tasks ({assigned.length})</h2></header>
            {!assigned.length && <p className="td-empty">No open tasks are assigned to you.</p>}
            <ul className="td-list">
              {assigned.map((t) => (
                <li key={t._id} className="td-task">
                  <div className="td-what"><b>{t.title}</b><small>{t.project} · {t.status} · {t.progress}% done</small></div>
                  <small>This week <b>{duration(weekHours(week, t._id))}</b> · Total {duration(t.actualHours)}{t.estimatedHours > 0 && ' of ' + duration(t.estimatedHours)}</small>
                  <div className="td-acts">
                    {open && !editing && <button type="button" disabled={busy} onClick={() => pick(t)}>Add time</button>}
                    <button type="button" disabled={busy} onClick={() => finish(t)}>Mark done</button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          {data.access.requests.length > 0 && (
            <details className="td-card">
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
          <section className="td-week-status"><div><strong>Weekly approvals</strong>
            <small>Review submitted weeks together or return individual entries for correction.</small></div>
            <Link to="/approvals?kind=sheets">Review &amp; bulk approve →</Link></section>
          {data.requests.map((r) => (
            <div className="td-card td-request" key={r._id}>
              <span><b>{r.employeeId?.name}</b> wants to change {r.dates.map(nice).join(', ')}<small>{r.reason}</small></span>
              <button className="td-primary" disabled={busy} onClick={() => decide(r._id, 'Approved')}>Approve</button>
              <button disabled={busy} onClick={() => decide(r._id, 'Rejected')}>Reject</button>
            </div>
          ))}
          {!team.length && <p className="td-card td-empty">No time logged and no open tasks in your team.</p>}
          {team.map((person) => (
            <div className="td-card" key={person.id}>
              <header className="td-person"><h2>{person.name}</h2><strong>{duration(sum(person.rows))} <small>{billed(person.rows)}</small></strong></header>
              {person.rows.length ? <Entries rows={person.rows} /> : <p className="td-empty">No time logged on this day.</p>}
              {person.tasks.length > 0 && (
                <details>
                  <summary>Assigned tasks ({person.tasks.length})</summary>
                  <ul className="td-list">
                    {person.tasks.map((t) => (
                      <li key={t._id} className="td-task">
                        <div className="td-what"><b>{t.title}</b><small>{t.project} · {t.status}</small></div>
                        <small>This week <b>{duration(weekHours(person.sheet, t._id))}</b></small>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          ))}
        </>
      )}
      </>}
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
