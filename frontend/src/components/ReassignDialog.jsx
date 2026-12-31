import { useState } from 'react';
import ProjectDialog from './ProjectDialog';

export default function ReassignDialog({ tasks, projects, roster, busy, close, submit }) {
  const [target, setTarget] = useState('');
  const [error, setError] = useState('');
  const owners = new Set(tasks.map(t => t.assigneeId._id));
  const selected = new Set(tasks.map(t => t.projectId));
  const groups = projects.filter(p => selected.has(p._id));
  // A transfer never adds someone to a project or silently skips a task.
  const teams = groups.map(p => new Set(p.memberIds.map(m => m?._id)));
  const candidates = roster.filter(e => !owners.has(e._id) && teams.every(team => team.has(e._id)))
    .sort((a,b) => a.name.localeCompare(b.name));
  const ready = candidates.some(e => e._id === target);
  const count = tasks.length === 1 ? '1 task' : tasks.length + ' tasks';
  async function confirm(e) {
    e.preventDefault();
    if (!ready || busy) return;
    setError('');
    try {
      await submit({ assigneeId: target, tasks: tasks.map(t => ({ taskId: t._id, from: t.assigneeId._id })) });
    } catch (err) {
      setError(err.response?.data?.message || 'Could not confirm the transfer. Refresh the task list before retrying.');
    }
  }
  return (
    <ProjectDialog close={close} preventClose={busy}>
      <form className="pm-modal wk-transfer" onSubmit={confirm}>
        <header>
          <h2 id="project-dialog-title">Reassign {count}</h2>
          <button type="button" disabled={busy} onClick={close} aria-label="Close">×</button>
        </header>
        <div className="pm-form-body">
          <div className="wk-transfer-list">
            {groups.map(p => (
              <section key={p._id}>
                <h3>{p.name}</h3>
                {tasks.filter(t => t.projectId === p._id).map(t => (
                  <div key={t._id}><strong>{t.title}</strong><small>{t.assigneeId.name} · {t.status}</small></div>
                ))}
              </section>
            ))}
          </div>
          {candidates.length ? (
            <label className="pm-field">
              <span>Reassign to</span>
              <select required disabled={busy} value={target} onChange={e => { setTarget(e.target.value); setError(''); }}>
                <option value="">Choose a team member</option>
                {candidates.map(p => <option key={p._id} value={p._id}>{p.name}{p.department ? ' · ' + p.department : ''}</option>)}
              </select>
              {groups.length > 1 && <small>Only members of all {groups.length} projects are listed.</small>}
            </label>
          ) : (
            <p className="pm-alert" role="alert">
              No other active member can take all selected tasks. Select fewer tasks or add a team member in Edit project.
            </p>
          )}
          <p>Progress and comments stay with each task. Hours already logged stay on the original employee’s timesheet.</p>
          {error && <p className="pm-alert" role="alert">{error}</p>}
        </div>
        <footer>
          <button type="button" disabled={busy} onClick={close}>Cancel</button>
          <button className="pm-primary" type="submit" disabled={busy || !ready}>{busy ? 'Reassigning…' : 'Reassign ' + count}</button>
        </footer>
      </form>
    </ProjectDialog>
  );
}
