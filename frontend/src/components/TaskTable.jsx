import { useState } from 'react';
import { ChevronDown, ChevronRight, Clock, UserRoundCheck } from 'lucide-react';

const states = ['To Do', 'In Progress', 'On Hold', 'In Review', 'Completed'];
const day = (v) => new Date(v.slice(0, 10) + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' });
const hours = (v) => Math.round(v * 10) / 10;

// One dense table for any number of projects and tasks: search, filter, and collapsible groups.
export function TaskTable({ tasks, projects, group, people, userEmployeeId, busy, onOpen, onOpenProject, onStatus, onLog, onReassign }) {
  const [query, setQuery] = useState('');
  const [project, setProject] = useState('');
  const [employee, setEmployee] = useState('');
  const [picked, setPicked] = useState({});
  const [show, setShow] = useState('open');
  const [closed, setClosed] = useState({});
  const owner = (t) => t.assigneeId?._id || t.assigneeId;
  const projectMap = new Map(projects.map(p => [p._id, p]));
  const staff = new Map();
  if (people) {
    for (const p of projects) {
      if (project && project !== p._id) continue;
      for (const m of p.memberIds) if (m) staff.set(m._id, m);
    }
    for (const t of tasks) if ((!project || project === t.projectId) && t.assigneeId?._id)
      staff.set(owner(t), t.assigneeId);
  }
  const inScope = tasks.filter((t) => (!project || t.projectId === project) && (!employee || owner(t) === employee) &&
    (!query || [t.title, t.assigneeId?.name, t.description].join(' ').toLowerCase().includes(query.trim().toLowerCase())));
  const filters = [['open', 'Open', (t) => t.status !== 'Completed'], ['done', 'Completed', (t) => t.status === 'Completed'], ['all', 'All', () => true]];
  const rows = inScope.filter(filters.find((f) => f[0] === show)[2]);
  const canMove = (t) => {
    const p = projectMap.get(t.projectId);
    return onReassign && p?.canManage && !p.archived && p.status !== 'Completed' &&
      t.assigneeId?._id && !t.archived && t.status !== 'Completed';
  };
  const available = rows.filter(canMove);
  const chosen = available.filter(t => picked[t._id] === owner(t));
  const all = chosen.length === available.length;
  const clear = () => setPicked({});
  const filter = (set, value) => { clear(); set(value); };
  const groups = new Map();
  for (const t of rows) {
    const key = group === 'project' ? t.projectId : group === 'person' ? owner(t) : 'all';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  const columns = people ? 6 : 5;
  return (
    <div className="wk-card wk-task-list">
      <div className="wk-toolbar">
        <input type="search" aria-label="Search tasks" placeholder={people ? 'Search task or person' : 'Search tasks'} value={query} onChange={(e) => filter(setQuery, e.target.value)} />
        {projects.length > 1 && (
          <select aria-label="Project" value={project} onChange={(e) => filter(setProject, e.target.value)}>
            <option value="">All projects</option>
            {projects.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
          </select>
        )}
        {people && (
          <select aria-label="Employee" value={employee} onChange={(e) => filter(setEmployee, e.target.value)}>
            <option value="">All employees</option>
            {employee && !staff.has(employee) && <option value={employee}>{tasks.find(t => owner(t) === employee)?.assigneeId?.name || 'Selected employee'} (no tasks)</option>}
            {[...staff.values()].sort((a,b) => a.name.localeCompare(b.name)).map(p => (
              <option key={p._id} value={p._id}>{p.name}{p.department ? ' · ' + p.department : ''}</option>
            ))}
          </select>
        )}
        <div className="wk-seg" aria-label="Show tasks">
          {filters.map(([key, label, test]) => (
            <button key={key} aria-pressed={show === key} onClick={() => filter(setShow, key)}>{label} <span>{inScope.filter(test).length}</span></button>
          ))}
        </div>
      </div>
      {available.length > 0 && (
        <div className="wk-bulk" data-selected={chosen.length > 0}>
          <label>
            <input type="checkbox" checked={all} disabled={busy}
              ref={el => { if (el) el.indeterminate = !!chosen.length && !all; }}
              onChange={() => setPicked(all ? {} : Object.fromEntries(available.map(t => [t._id, owner(t)])))} />
            Select all ({available.length})
          </label>
          {chosen.length > 0 && (
            <>
              <span role="status">{chosen.length} selected</span>
              <button className="wk-link" disabled={busy} onClick={clear}>Clear</button>
              <button className="wk-primary" disabled={busy || chosen.length > 1000} onClick={() => onReassign(chosen, clear)}>
                <UserRoundCheck size={15} /> Reassign selected
              </button>
              {chosen.length > 1000 && <small>Select up to 1,000 tasks at a time.</small>}
            </>
          )}
        </div>
      )}
      <div className="wk-scroll">
        <table className="wk-table wk-tasks">
          <thead>
            <tr><th>Task</th>{people && <th>Assignee</th>}<th>Status</th><th>Progress</th><th>Hours</th><th><span className="visually-hidden">Actions</span></th></tr>
          </thead>
          {[...groups].map(([key, list]) => {
            const info = group === 'project' ? projectMap.get(key) : null;
            const label = info?.name || list[0].assigneeId?.name || 'Unassigned';
            const shut = closed[key] && !query;
            return (
              <tbody key={key}>
                {group !== 'none' && (
                  <tr className="wk-group">
                    <th colSpan={columns} scope="rowgroup">
                      <div>
                        <button aria-expanded={!shut} onClick={() => setClosed((c) => ({ ...c, [key]: !c[key] }))}>
                          {shut ? <ChevronRight size={16} /> : <ChevronDown size={16} />} {label} <span>{list.length}</span>
                        </button>
                        {info && <span className="wk-group-info"><progress max="100" value={info.progress} /> {info.progress}% · Due {day(info.dueDate)}
                          {onOpenProject && <button className="wk-link" onClick={() => onOpenProject(key)}>Open project</button>}</span>}
                      </div>
                    </th>
                  </tr>
                )}
                {!shut && list.map((t) => {
                  const own = owner(t) === userEmployeeId;
                  const manage = projectMap.get(t.projectId)?.canManage;
                  const movable = canMove(t);
                  const checked = !!movable && picked[t._id] === owner(t);
                  return (
                    <tr key={t._id} className={checked ? "editing" : undefined}>
                      <td className="wk-name">
                        <div className="wk-task-pick">
                          {movable && <input type="checkbox" aria-label={'Select ' + t.title} checked={checked} disabled={busy}
                            onChange={() => setPicked(prev => ({ ...prev, [t._id]: checked ? undefined : owner(t) }))} />}
                          <button className="wk-link" title={t.title} onClick={() => onOpen(t._id)}>{t.parentId ? '↳ ' : ''}{t.title}</button>
                        </div>
                        {(t.selfAdded || t.priority === 'High' || t.priority === 'Urgent') && (
                          <small>{[t.selfAdded && 'Self-added', ['High', 'Urgent'].includes(t.priority) && t.priority + ' priority'].filter(Boolean).join(' · ')}</small>
                        )}
                      </td>
                      {people && <td data-label="Assignee">{t.assigneeId?.name || 'Unassigned'}</td>}
                      <td data-label="Status">
                        {own || manage ? (
                          <select className="wk-status" aria-label={'Status of ' + t.title} data-v={t.status} value={t.status} disabled={busy} onChange={(e) => onStatus(t, e.target.value)}>
                            {states.map((s) => <option key={s} disabled={s === 'To Do' && t.actualHours > 0}>{s}</option>)}
                          </select>
                        ) : <span className="wk-badge" data-v={t.status}>{t.status}</span>}
                      </td>
                      <td data-label="Progress"><span className="wk-bar"><progress max="100" value={t.progress} />{t.progress}%</span></td>
                      <td data-label="Hours" className="wk-num">{hours(t.actualHours)}{t.estimatedHours > 0 && <em> / {t.estimatedHours}</em>} h</td>
                      <td className="wk-actions">
                        {movable && !chosen.length && <button disabled={busy} aria-label={'Reassign ' + t.title} onClick={() => onReassign([t], clear)}>Reassign</button>}
                        {own && t.status !== 'Completed' && <button onClick={() => onLog(t)}><Clock size={14} /> Log time</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            );
          })}
        </table>
      </div>
      {!rows.length && <p className="wk-empty">{tasks.length ? 'No tasks match this filter.' : 'No tasks yet.'}</p>}
    </div>
  );
}

const health = (p, today) => {
  if (p.archived) return 'Archived';
  if (p.status === 'Completed' || p.status === 'On Hold' || p.status === 'Planned') return p.status;
  const start = Date.parse(p.startDate.slice(0, 10)), end = Date.parse(p.dueDate.slice(0, 10)) + 86400000;
  if (p.dueDate.slice(0, 10) < today && p.progress < 100) return 'Overdue';
  // Behind: much more of the timeline has passed than of the work.
  return (Date.parse(today) - start) / (end - start) * 100 - p.progress > 20 ? 'Behind' : 'On track';
};

export function ProjectList({ projects, today, onOpen }) {
  const [query, setQuery] = useState('');
  const rows = projects.filter((p) => (p.name + ' ' + (p.client || '')).toLowerCase().includes(query.trim().toLowerCase()));
  if (!projects.length) return <div className="wk-card"><p className="wk-empty">No projects yet.</p></div>;
  return (
    <div className="wk-card">
      <div className="wk-toolbar">
        <input type="search" aria-label="Find a project" placeholder="Search projects" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="wk-scroll">
        <table className="wk-table wk-projects">
          <thead><tr><th>Project</th><th>Health</th><th>Timeline</th><th>Progress</th><th>Tasks done</th></tr></thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p._id}>
                <td className="wk-name">
                  <button className="wk-link" onClick={() => onOpen(p._id)}>{p.name}</button>
                  <small>{[p.ownerUserId?.name, p.client].filter(Boolean).join(' · ')}</small>
                </td>
                <td data-label="Health"><span className="wk-badge" data-v={health(p, today)}>{health(p, today)}</span></td>
                <td data-label="Timeline">{day(p.startDate)} – {day(p.dueDate)}</td>
                <td data-label="Progress"><span className="wk-bar"><progress max="100" value={p.progress} />{p.progress}%</span></td>
                <td data-label="Tasks done" className="wk-num">{p.completed} / {p.taskCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="wk-empty">No project matches your search.</p>}
    </div>
  );
}
