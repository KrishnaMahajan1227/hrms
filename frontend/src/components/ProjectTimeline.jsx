const day = (value) => Date.parse(value.slice(0, 10) + 'T00:00:00Z');
const label = (value) => new Date(day(value)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

// Who is doing what, and when: tasks grouped by person on the project's date range.
export default function ProjectTimeline({ project, tasks, today, onOpen }) {
  const start = day(project.startDate);
  const span = Math.max(1, (day(project.dueDate) - start) / 86400000 + 1);
  const at = (time) => Math.min(100, Math.max(0, ((time - start) / 86400000 / span) * 100));
  const people = new Map();
  for (const task of [...tasks].sort((a, b) => a.startDate.localeCompare(b.startDate))) {
    const key = task.assigneeId?._id || 'none';
    if (!people.has(key)) people.set(key, { name: task.assigneeId?.name || 'Unassigned', rows: [] });
    people.get(key).rows.push(task);
  }
  if (!tasks.length) return <p>No matching tasks.</p>;
  return (
    <div className="pm-timeline">
      <p>{label(project.startDate)} to {label(project.dueDate)}. Select a task to see or change it.</p>
      {[...people].map(([key, person]) => (
        <section key={key}>
          <h3>{person.name}</h3>
          {person.rows.map((task) => {
            const left = at(day(task.startDate));
            const late = task.status !== 'Completed' && !task.historyOnly && task.dueDate.slice(0, 10) < today;
            return (
              <div className="pm-timeline-row" key={task._id}>
                <button className="pm-link" onClick={() => onOpen(task._id)}>{task.title}</button>
                <small className={late ? 'pm-overdue' : ''}>
                  {label(task.startDate)} – {label(task.dueDate)} · {late ? 'Overdue' : task.status}
                </small>
                <div className="pm-track" aria-hidden="true">
                  <span className={late ? 'late' : task.status === 'Completed' ? 'done' : ''}
                    style={{ left: left + '%', width: Math.max(1, at(day(task.dueDate) + 86400000) - left) + '%' }} />
                </div>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
