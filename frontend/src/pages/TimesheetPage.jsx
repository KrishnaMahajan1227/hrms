import {
  Plus,
  Trash2,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Inbox,
} from 'lucide-react';
import { useContext, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import useQuietRefresh from '../components/useQuietRefresh';
import axios from 'axios';
import { apiBase } from '../api';
import StaffProfile from '../components/StaffProfile';
import ProtectedRoute from '../components/ProtectedRoute';
import { AuthContext } from '../context/authContext';
import '../styles/TimesheetPage.css';

const url = apiBase + '/api/timesheets';
const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const fields = ['project', 'task', 'hours', 'notes'];
const labels = {
  project: 'Project',
  task: 'Task',
  hours: 'Hours',
  notes: 'Notes',
};
const blank = (day) => ({ day, project: '', task: '', hours: '', notes: '' });
const localDate = (date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
function shift(date, days) {
  const result = new Date(date + 'T12:00:00');
  result.setDate(result.getDate() + days);
  return localDate(result);
}
function monday(date) {
  const daysSinceMonday = (new Date(date + 'T12:00:00').getDay() + 6) % 7;
  return shift(date, -daysSinceMonday);
}
const displayDate = (date) =>
  new Date(date + 'T12:00:00').toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  });
function weekEntries(saved = []) {
  return days.flatMap((_, day) => {
    const rows = saved.filter((row) => row.day === day);
    return rows.length ? rows.map((row) => ({ ...row, hours: String(row.hours || '') })) : [blank(day)];
  });
}
const hoursLabel = (hours) => Number(Number(hours || 0).toFixed(2)) + ' h';
const billedLabel = (rows = []) =>
  rows.some((r) => r.billedHours != null)
    ? ' · Billed ' + hoursLabel(rows.reduce((t, r) => t + Math.min(Number(r.billedHours || 0), Number(r.hours || 0)), 0))
    : '';
function LoggedEntries({ entries = [], chosenDay = -1 }) {
  const visible = entries.filter(
    (r) =>
      (chosenDay === -1 || r.day === chosenDay) &&
      (Number(r.hours) > 0 || r.project || r.task || r.notes),
  );
  if (!visible.length)
    return (
      <p className="ts-empty">No time logged for {chosenDay < 0 ? 'this week' : days[chosenDay]}.</p>
    );
  return visible.map((e, i) => (
    <div className="ts-detail" key={i}>
      <strong>{days[e.day]}</strong>
      <span>{[e.project, e.task, e.notes].filter(Boolean).join(' · ') || 'Hours logged'}</span>
      <b>{hoursLabel(e.hours) + billedLabel([e])}</b>
    </div>
  ));
}

function Status({ value }) {
  return <span className={'status-pill ' + value}>{value}</span>;
}

function TimesheetWorkspace() {
  const { user } = useContext(AuthContext);
  const [params, setParams] = useSearchParams();
  const canReview = ['Admin', 'HR', 'Manager'].includes(user.role);
  const mine = !canReview || params.get('view') === 'mine';
  const history = useRef(new Map());
  const [week, setWeek] = useState(() => monday(localDate(new Date())));
  const [chosenDay, pickDay] = useState(-1);
  const [taskError, warn] = useState('');
  const [stage, filterStage] = useState('');
  const [rows, setRows] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [selected, setSelected] = useState([]);
  const [entries, setEntries] = useState(weekEntries);
  const [employee, setEmployee] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadAttempt, retry] = useState(0);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    const prompt = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', prompt);
    return () => window.removeEventListener('beforeunload', prompt);
  }, [dirty]);
  const [rejectId, setRejectId] = useState(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!mine || !user.employeeId) return;
    const ctrl = new AbortController();
    warn('');
    setTasks([]);
    axios
      .get(apiBase + '/api/projects/my-tasks', { signal: ctrl.signal, fresh:loadAttempt>0 })
      .then((r) => setTasks(r.data))
      .catch(() => {
        if (!ctrl.signal.aborted) warn('Assigned tasks could not be loaded. Reload the week to retry.');
      });
    return () => ctrl.abort();
  }, [mine, user.employeeId, week, loadAttempt]);
  const cacheKey = [user._id, mine, week].join('/');
  useEffect(() => {
    const request = new AbortController();
    const cached = history.current.get(cacheKey);
    setLoading(true);
    filterStage('');
    pickDay(-1);
    setLoaded(Boolean(cached));
    setRows(cached || []);
    setEntries(weekEntries(mine ? cached?.[0]?.entries : []));
    setDirty(false);
    setMessage('');
    setError('');
    setRejectId(null);
    setReason('');
    setEmployee('');
    setSelected([]);
    const query = { weekStart: week };
    if (mine && user.employeeId) query.employeeId = user.employeeId;
    async function load() {
      try {
        if (mine && !user.employeeId)
          throw new Error('Ask HR to link your employee profile to use weekly timesheets.');
        const response = await axios.get(url, {
          params: query, fresh:loadAttempt>0,
          signal: request.signal,
        });
        if (request.signal.aborted) return;
        if (history.current.size >= 8) history.current.delete(history.current.keys().next().value);
        history.current.set(cacheKey, response.data);
        setRows(response.data);
        setEntries(weekEntries(mine ? response.data[0]?.entries : []));
        setLoaded(true);
      } catch (e) {
        if (!request.signal.aborted)
          setError(e.response?.data?.message || e.message || 'Unable to load this week.');
      } finally {
        if (!request.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => request.abort();
  }, [week, mine, user.employeeId, loadAttempt, cacheKey]);

  const background = useRef(null);
  function cancelBackground() {
    background.current?.abort();
  }
  useEffect(() => cancelBackground, [week, mine]);
  useQuietRefresh(
    async () => {
      cancelBackground();
      const request = new AbortController();
      background.current = request;
      try {
        const { data } = await axios.get(url, {
          params: {
            weekStart: week,
            employeeId: mine ? user.employeeId : undefined,
          },
          signal: request.signal,
        });
        if (request.signal.aborted) return;
        history.current.set(cacheKey, data);
        setRows(data);
        if (mine)
          axios
            .get(apiBase + '/api/projects/my-tasks', { signal: request.signal })
            .then((r) => setTasks(r.data))
            .catch(() => {});
        if (mine) setEntries(weekEntries(data[0]?.entries));
      } catch (e) {
        if (!request.signal.aborted)
          setError(e.response?.data?.message || 'Could not check for timesheet updates.');
      }
    },
    loaded && !loading && !dirty && !saving && !rejectId && !selected.length,
  );
  const sheet = mine ? rows[0] : null;
  const status = sheet?.status || 'Draft';
  // Pre-fill every currently assigned task that overlaps the selected week.
  // Empty suggestions are display-only until the employee records hours or notes.
  useEffect(() => {
    if (!mine || !loaded || loading || dirty || saving || ['Approved', 'Pending'].includes(status))
      return;
    setEntries((prev) => {
      let result = [...prev];
      const weekEnd = shift(week, 6),
        now = localDate(new Date());
      for (const task of tasks) {
        const start = task.startDate?.slice(0, 10) || week,
          end = task.dueDate?.slice(0, 10) || weekEnd;
        if (
          start > weekEnd ||
          end < week ||
          task.status === 'Completed' || task.historyOnly ||
          (!task.plannedDates?.length && result.some((r) => r.taskId === task._id))
        )
          continue;
        const chosen =
          now >= week && now <= weekEnd && now >= start && now <= end
            ? now
            : start > week
              ? start
              : week;
        // A dated plan is suggested only on its scheduled days through today.
        // Empty suggestions stay out of the database and out of hour totals.
        const dates = task.plannedDates?.length
          ? task.plannedDates.filter(d => d >= week && d <= weekEnd && d <= now)
          : [chosen];
        for (const workDay of dates) {
          const day = (new Date(workDay + 'T12:00:00').getDay() + 6) % 7;
          if (result.some(r => r.day === day && r.taskId === task._id)) continue;
          const row = {
            ...blank(day),
            taskId: task._id,
            projectId: task.projectId,
            project: task.project,
            task: task.title,
          };
          const replace = result.findIndex(
            (r) => r.day === day && !r.taskId && !r.project && !r.task && !r.hours && !r.notes,
          );
          if (replace >= 0) result[replace] = row;
          else if (result.length < 100) result.push(row);
        }
      }
      return result.sort((a, b) => a.day - b.day);
    });
  }, [tasks, week, mine, loaded, loading, dirty, saving, status]);
  const submitted = ['Approved', 'Pending'].includes(status);
  const locked = loading || !loaded || saving || submitted;
  const total = entries.reduce((sum, row) => sum + Number(row.hours || 0), 0);
  const teamRows = rows.filter((r) => r.employeeId?._id !== user.employeeId);
  const reviewRows = teamRows
    .filter((r) => !stage || r.status === stage)
    .filter((row) => !employee || row.employeeId?._id === employee)
    .sort(
      (a, b) =>
        Number(b.status === 'Pending') - Number(a.status === 'Pending') ||
        (a.employeeId?.name || '').localeCompare(b.employeeId?.name || ''),
    );
  const people = [
    ...new Map(
      teamRows
        .filter((row) => row.employeeId)
        .map((row) => [row.employeeId._id, row.employeeId.name || 'Employee']),
    ),
  ].sort((a, b) => a[1].localeCompare(b[1]));
  function update(next) {
    cancelBackground();
    setEntries(next);
    setDirty(true);
    setMessage('');
  }
  function mayLeaveWeek() {
    return !dirty || window.confirm('Discard unsaved changes to this week?');
  }
  function changeWeek(value) {
    if (value && monday(value) !== week && mayLeaveWeek()) setWeek(monday(value));
  }
  async function save(nextStatus) {
    if (locked) return;
    setError('');
    setMessage('');
    const daily = Array(7).fill(0);
    if (
      entries.some(
        (r) => r.hours !== '' && (!Number.isFinite(+r.hours) || +r.hours < 0 || +r.hours > 24),
      )
    ) {
      setError('Enter hours between 0 and 24.');
      return;
    }
    const filled = entries.filter(
      (row) => Number(row.hours) > 0 || row.notes || (!row.taskId && (row.project || row.task)),
    );
    const data = (filled.length ? filled : [blank(0)]).map((row) => ({
      ...row,
      hours: Number(row.hours || 0),
    }));
    data.forEach((row) => {
      daily[row.day] += row.hours;
    });
    if (
      data.some((row) => !Number.isFinite(row.hours) || row.hours < 0) ||
      daily.some((sum) => sum > 24)
    ) {
      setError('Each day must total between 0 and 24 hours.');
      return;
    }
    if (nextStatus === 'Pending' && total <= 0) {
      setError('Enter hours before submitting this week.');
      return;
    }
    cancelBackground();
    setSaving(true);
    try {
      const { data: result } = await axios.post(url + '/upsert', {
        weekStart: week,
        entries: data,
        status: nextStatus,
        revision: sheet?.updatedAt || '',
      });
      history.current.clear();
      history.current.set(cacheKey, [result]);
      setRows([result]);
      setEntries(weekEntries(result.entries));
      setDirty(false);
      setMessage(nextStatus === 'Draft' ? 'Draft saved.' : 'Week submitted for review.');
    } catch (e) {
      setError(e.response?.data?.message || 'Unable to save this week.');
    } finally {
      setSaving(false);
    }
  }
  async function decide(id, nextStatus) {
    cancelBackground();
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const { data: result } = await axios.put(url + '/' + id + '/status', {
        status: nextStatus,
        rejectReason: nextStatus === 'Rejected' ? reason.trim() : '',
      });
      history.current.clear();
      setRows((previous) =>
        previous.map((row) =>
          row._id === id
            ? {
                ...row,
                status: result.status,
                rejectReason: result.rejectReason,
              }
            : row,
        ),
      );
      setSelected((prev) => prev.filter((item) => item !== id));
      setRejectId(null);
      setReason('');
      setMessage(nextStatus === 'Approved' ? 'Timesheet approved.' : 'Timesheet returned to employee.');
    } catch (e) {
      setError(e.response?.data?.message || 'Unable to record this decision.');
    } finally {
      setSaving(false);
    }
  }

  async function approveSelected() {
    if (!selected.length || saving || loading) return;
    cancelBackground();
    setSaving(true);
    setError('');
    try {
      await axios.post(url + '/bulk-approve', { ids: selected });
      setRows((prev) => prev.map((r) => (selected.includes(r._id) ? { ...r, status: 'Approved' } : r)));
      setSelected([]);
      setMessage('Selected timesheets approved.');
      history.current.clear();
    } catch (e) {
      setError(e.response?.data?.message || 'Unable to approve selected sheets');
    } finally {
      setSaving(false);
    }
  }
  const eligible = reviewRows.filter(
    (r) => r.status === 'Pending' && r.employeeId?._id !== user.employeeId,
  );
  // Employees pick from what their Manager or TL assigned. Others keep free text if they have no tasks.
  const useLists = tasks.length > 0;
  // A row typed by hand (now or saved earlier) stays a text box.
  const typed = (row) => row.manual || (!row.taskId && !row.projectId && Boolean(row.project || row.task));
  const patchRow = (index, changes) =>
    update(entries.map((row, i) => (i === index ? { ...row, ...changes } : row)));
  const OWN = '__own';
  const openTasks = (row) => {
    const date = shift(week, row.day);
    return tasks.filter(
      (t) =>
        t.status !== 'Completed' &&
        (!(t.historyOnly || t.plannedDates?.length) ||
          (date >= t.startDate.slice(0, 10) && date <= t.dueDate.slice(0, 10))),
    );
  };
  const chooseProject = (index, id) => {
    if (id === OWN) return patchRow(index, { manual: true, ownTask: false, projectId: undefined, project: '', taskId: undefined, task: '' });
    const project = tasks.find((t) => t.projectId === id)?.project || '';
    update(
      entries.map((row, i) =>
        i === index ? { ...row, manual: false, ownTask: false, projectId: id || undefined, project, taskId: undefined, task: '' } : row,
      ),
    );
  };
  const chooseTask = (index, id) => {
    if (id === OWN) return patchRow(index, { ownTask: true, taskId: undefined, task: '' });
    const task = tasks.find((t) => t._id === id);
    update(
      entries.map((r, i) =>
        i === index
          ? {
              ...r,
              taskId: task?._id || undefined,
              projectId: task?.projectId || r.projectId,
              project: task?.project || r.project,
              task: task?.title || '',
            }
          : r,
      ),
    );
  };
  if (mine && !user.employeeId && canReview)
    return (
      <section className="ts-pro">
        <h1>My timesheet</h1>
        <StaffProfile />
      </section>
    );
  return (
    <section className="ts-pro">
      <header className="ts-heading">
        <div>
          <h1>{mine ? 'My timesheet' : 'Team timesheets'}</h1>
          <p>
            {mine
              ? 'Log time by day and submit your week for review.'
              : 'Check hours, review work and approve submitted weeks.'}
          </p>
        </div>
        {canReview && (
          <div className="ts-tabs" aria-label="Timesheet view">
            {[
              [false, 'Team timesheets'],
              [true, 'My timesheet'],
            ].map(([personal, label]) => (
              <button
                key={label}
                disabled={saving}
                aria-pressed={mine === personal}
                onClick={() => {
                  if (personal !== mine && mayLeaveWeek())
                    setParams(personal ? { view: 'mine' } : {}, {
                      replace: true,
                    });
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </header>
      <div className="ts-panel">
        <div className="ts-toolbar">
          <div>
            <h2>
              <CalendarDays size={18} /> {mine ? 'Week overview' : 'Review period'}
            </h2>
            <span>
              {displayDate(week)} – {displayDate(shift(week, 6))}, {shift(week, 6).slice(0, 4)}
            </span>
          </div>
          {mine && loaded && <Status value={status} />}
          <div className="ts-week">
            <button disabled={saving} onClick={() => changeWeek(localDate(new Date()))}>
              This week
            </button>
            <button
              aria-label="Previous week"
              disabled={saving}
              onClick={() => changeWeek(shift(week, -7))}
            >
              <ChevronLeft size={16} />
            </button>
            <input
              type="date"
              aria-label="Week containing"
              value={week}
              disabled={saving}
              onChange={(e) => changeWeek(e.target.value)}
            />
            <button aria-label="Next week" disabled={saving} onClick={() => changeWeek(shift(week, 7))}>
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
        {error && (
          <div
            className="ts-feedback ts-error"
            role="alert"
            ref={(el) => el?.scrollIntoView({ block: 'nearest' })}
          >
            {error}{' '}
            {!loading && (
              <button
                onClick={() => {
                  if (mayLeaveWeek()) retry((n) => n + 1);
                }}
              >
                Reload week
              </button>
            )}
          </div>
        )}
        {message && (
          <p className="ts-feedback" role="status">
            {message}
          </p>
        )}
        {loading && !loaded && (
          <div className="route-placeholder" role="status" aria-label="Opening week" />
        )}
        {loaded && mine && (
          <>
            <div className="week-strip" aria-label="Filter entries by day">
              <button aria-pressed={chosenDay === -1} onClick={() => pickDay(-1)}>
                Full week<b>{hoursLabel(total)}</b>
              </button>
              {days.map((d, i) => (
                <button key={d} aria-pressed={chosenDay === i} onClick={() => pickDay(i)}>
                  {d} {shift(week, i).slice(-2)}
                  <b>
                    {hoursLabel(
                      entries.filter((r) => r.day === i).reduce((t, r) => t + Number(r.hours || 0), 0),
                    )}
                  </b>
                </button>
              ))}
            </div>
            {sheet?.rejectReason && (
              <p className="ts-feedback ts-error">Reviewer feedback · {sheet.rejectReason}</p>
            )}
            {taskError && <p className="ts-feedback ts-error">{taskError}</p>}
            {tasks.length > 0 && !locked && !entries.some(r => r.notes?.startsWith('Suggested • ')) && (
              <div className="ts-feedback">
                Pick an assigned project and task, or choose “Type my own”.
              </div>
            )}
            {!submitted && entries.some(r => r.notes?.startsWith('Suggested • ')) && (
              <div className="ts-feedback">
                Website notes are suggestions. Check the dates, edit the notes and enter verified hours.
                Delete any entries that do not apply. Only submit after reviewing the entire week.
              </div>
            )}
            {submitted ? (
              <div className="ts-submitted">
                <LoggedEntries entries={entries} chosenDay={chosenDay} />
              </div>
            ) : (
              <>
                <div className="ts-grid-head" aria-hidden="true">
                  <span>Day</span>
                  {fields.map((f) => (
                    <span key={f}>{labels[f]}</span>
                  ))}
                  <span>Actions</span>
                </div>
                {entries.map((row, index) => {
                  if (chosenDay !== -1 && row.day !== chosenDay) return null;
                  const assignment = row.taskId && tasks.find(t => t._id === row.taskId);
                  const workDate = shift(week,row.day);
                  const step = assignment?.plan?.split('\n').find(line => line.startsWith(workDate + ' '));
                  const first = entries[index - 1]?.day !== row.day;
                  const last = entries[index + 1]?.day !== row.day;
                  return (
                    <div
                      className={'ts-entry' + (assignment?.historyOnly || assignment?.plannedDates?.length ? ' ts-planned' : '')}
                      key={row.day + '-' + index}
                      role="group"
                      aria-label={days[row.day] + ' entry'}
                    >
                      <div className="ts-day">
                        <strong>{days[row.day]}</strong>
                        <small>{displayDate(shift(week, row.day))}</small>
                      </div>
                      {fields.map((field) => (
                        <label key={field} className={'ts-field ts-' + field}>
                          <span>{labels[field]}</span>
                          {field === 'project' && !locked && useLists && !typed(row) ? (
                            <select
                              aria-label={days[row.day] + ' project'}
                              value={row.projectId || ''}
                              onChange={(e) => chooseProject(index, e.target.value)}
                            >
                              <option value="">{row.projectId ? 'Select project' : row.project || 'Select project'}</option>
                              {row.projectId && !openTasks(row).some((t) => t.projectId === row.projectId) && (
                                <option value={row.projectId}>{row.project}</option>
                              )}
                              {[...new Map(openTasks(row).map((t) => [t.projectId, t.project]))].map(([value, name]) => (
                                <option key={value} value={value}>{name}</option>
                              ))}
  <option value={OWN}>+ Type my own</option>
                            </select>
                          ) : field === 'task' && !locked && useLists && !typed(row) && !row.ownTask && !(row.projectId && !row.taskId && row.task) ? (
                            <select
                              aria-label={days[row.day] + ' assigned task'}
                              title={row.task || 'Choose task'}
                              value={row.taskId || ''}
                              onChange={(e) => chooseTask(index, e.target.value)}
                            >
                              <option value="">{row.taskId ? 'Select task' : row.task || 'Select task'}</option>
                              {row.taskId && !openTasks(row).some((t) => t._id === row.taskId) && (
                                <option value={row.taskId}>{row.task}</option>
                              )}
                              {openTasks(row)
                                .filter((t) => !row.projectId || t.projectId === row.projectId)
                                .map((t) => (
                                  <option key={t._id} value={t._id}>{t.title}</option>
                                ))}
  <option value={OWN}>+ Type my own</option>
                            </select>
                          ) : field === 'notes' && (assignment?.historyOnly || assignment?.plannedDates?.length) ? (
                            <textarea
                              aria-label={days[row.day] + ' Notes'}
                              value={row.notes || ''}
                              placeholder="Work notes"
                              disabled={locked}
                              rows={row.notes?.length > 34 ? 3 : 1}
                              onChange={e=>update(entries.map((r,i)=>i===index?{...r,notes:e.target.value}:r))}
                            />
                          ) : (
                            <input
                              type={field === 'hours' ? 'number' : 'text'}
                              min={field === 'hours' ? 0 : undefined}
                              max={field === 'hours' ? 24 : undefined}
                              step={field === 'hours' ? 'any' : undefined}
                              aria-label={days[row.day] + ' ' + labels[field]}
                              value={row[field] ?? ''}
                              placeholder={
                                field === 'hours'
                                  ? '0'
                                  : field === 'notes'
                                    ? 'Optional note'
                                    : field === 'project'
                                      ? 'Project name'
                                      : 'Work description'
                              }
                              disabled={locked || (!!row.taskId && ['project', 'task'].includes(field))}
                              onChange={(e) =>
                                update(
                                  entries.map((entry, i) =>
                                    i === index ? { ...entry, [field]: e.target.value } : entry,
                                  ),
                                )
                              }
                            />
                          )}
                        </label>
                      ))}
                      {!locked && (
                        <div className="ts-row-actions">
                          {last && (
                            <button
                              aria-label={'Add entry for ' + days[row.day]}
                              title="Add entry"
                              disabled={entries.length >= 100}
                              onClick={() => {
                                update([
                                  ...entries.slice(0, index + 1),
                                  blank(row.day),
                                  ...entries.slice(index + 1),
                                ]);
                              }}
                            >
                              <Plus size={16} />
                            </button>
                          )}
                          {(!first ||
                            !last ||
                            row.taskId ||
                            row.project ||
                            row.task ||
                            row.hours ||
                            row.notes) && (
                            <button
                              aria-label={'Remove entry for ' + days[row.day]}
                              title="Clear or remove entry"
                              onClick={() => {
                                update(
                                  first && last
                                    ? entries.map((r, i) => (i === index ? blank(row.day) : r))
                                    : entries.filter((_, i) => i !== index),
                                );
                              }}
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      )}
                      {step && <div className="ts-plan-step"><b>Plan</b> {step.slice(10).replace(/^[\s·]+/,'')}</div>}
                    </div>
                  );
                })}
                <footer className="ts-footer">
                  <strong>
                    <Clock3 size={16} /> {hoursLabel(total)}{' '}
                    <small>{billedLabel(entries)}{dirty ? ' · Unsaved changes' : ' · Week total'}</small>
                  </strong>
                  <button disabled={locked} onClick={() => save('Draft')}>
                    Save draft
                  </button>
                  <button className="ts-primary" disabled={locked} onClick={() => save('Pending')}>
                    Submit week
                  </button>
                </footer>
              </>
            )}
          </>
        )}
        {loaded && !mine && (
          <>
            <div className="ts-stats">
              <div>
                <Inbox size={19} />
                <span>Awaiting review</span>
                <b>
                  {
                    teamRows.filter(
                      (r) => r.status === 'Pending' && r.employeeId?._id !== user.employeeId,
                    ).length
                  }
                </b>
              </div>
              <div>
                <CheckCircle2 size={19} />
                <span>Approved</span>
                <b>{teamRows.filter((r) => r.status === 'Approved').length}</b>
              </div>
              <div>
                <Clock3 size={19} />
                <span>Approved hours</span>
                <b>
                  {hoursLabel(
                    teamRows.reduce((sum, r) => sum + (r.status === 'Approved' ? r.totalHours : 0), 0),
                  )}
                </b>
              </div>
            </div>
            <div className="ts-review-tools">
              <label>
                Status{' '}
                <select
                  value={stage}
                  onChange={(e) => {
                    filterStage(e.target.value);
                    setSelected([]);
                    setRejectId(null);
                    setReason('');
                  }}
                >
                  <option value="">All statuses</option>
                  {['Pending', 'Approved', 'Rejected', 'Draft'].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              {eligible.length > 0 && (
                <div>
                  <button
                    disabled={saving}
                    onClick={() => {
                      cancelBackground();
                      setSelected(selected.length ? [] : eligible.slice(0, 100).map((r) => r._id));
                    }}
                  >
                    {selected.length ? 'Clear selection' : 'Select pending'}
                  </button>{' '}
                  <button
                    className="ts-primary"
                    disabled={saving || !selected.length}
                    onClick={approveSelected}
                  >
                    Approve selected ({selected.length})
                  </button>
                </div>
              )}
              <label>
                Employee{' '}
                <select
                  value={employee}
                  disabled={saving}
                  onChange={(e) => {
                    setEmployee(e.target.value);
                    setSelected([]);
                    setRejectId(null);
                    setReason('');
                  }}
                >
                  <option value="">All employees</option>
                  {people.map(([id, name]) => (
                    <option value={id} key={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {reviewRows.length === 0 && (
              <p className="ts-empty">
                {employee || stage
                  ? 'No timesheets match these filters.'
                  : 'No timesheets for this week.'}
              </p>
            )}
            {reviewRows.map((row) => (
              <article key={row._id} className="ts-review">
                <div className="ts-review-line">
                  {row.status === 'Pending' && row.employeeId?._id !== user.employeeId && (
                    <input
                      disabled={saving || (!selected.includes(row._id) && selected.length >= 100)}
                      type="checkbox"
                      aria-label={'Select ' + row.employeeId?.name}
                      checked={selected.includes(row._id)}
                      onChange={(e) =>
                        setSelected((prev) =>
                          e.target.checked ? [...prev, row._id] : prev.filter((id) => id !== row._id),
                        )
                      }
                    />
                  )}
                  <strong>{row.employeeId?.name || 'Employee'}</strong>
                  <span>{hoursLabel(row.totalHours) + billedLabel(row.entries)}</span>
                  <Status value={row.status} />
                </div>
                <details>
                  <summary>View entries</summary>
                  <LoggedEntries entries={row.entries} />
                </details>
                {row.rejectReason && <p className="ts-reason">Reviewer feedback · {row.rejectReason}</p>}
                {row.status === 'Pending' &&
                  row.employeeId?._id !== user.employeeId &&
                  (rejectId === row._id ? (
                    <form
                      className="ts-decision"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (reason.trim()) decide(row._id, 'Rejected');
                      }}
                    >
                      <label>
                        Reason for rejection
                        <input
                          required
                          autoFocus
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                        />
                      </label>
                      <button disabled={saving || !reason.trim()}>Confirm rejection</button>
                      <button type="button" disabled={saving} onClick={() => setRejectId(null)}>
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <div className="ts-review-actions">
                      <button
                        disabled={saving}
                        className="ts-primary"
                        onClick={() => decide(row._id, 'Approved')}
                      >
                        Approve
                      </button>
                      <button
                        disabled={saving}
                        onClick={() => {
                          cancelBackground();
                          setRejectId(row._id);
                          setReason('');
                        }}
                      >
                        Reject
                      </button>
                    </div>
                  ))}
              </article>
            ))}
          </>
        )}
      </div>
    </section>
  );
}

export default function TimesheetPage() {
  return (
    <ProtectedRoute roles={['Employee', 'HR', 'Manager', 'Admin']} modules={['Timesheets']}>
      <TimesheetWorkspace />
    </ProtectedRoute>
  );
}
