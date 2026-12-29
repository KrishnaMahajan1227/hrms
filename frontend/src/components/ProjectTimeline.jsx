const day = (value) => Date.parse(value.slice(0, 10) + 'T00:00:00Z');
const label = (value) => new Date(day(value)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' });

// Project timelines only. Tasks have no dates; their progress rolls up into the project.
export default function ProjectTimeline({ projects, activeId, today, onOpen }) {
  const start = Math.min(...projects.map((p) => day(p.startDate)));
  const end = Math.max(...projects.map((p) => day(p.dueDate))) + 86400000;
  const at = (time) => Math.min(100, Math.max(0, ((time - start) / (end - start)) * 100));
  if (!projects.length) return <p>No active projects.</p>;
  return (
    <div className="pm-timeline">
      <p>Project timelines. The filled part of each bar is the progress. Select a project to open it.</p>
      <section>
        {[...projects].sort((a, b) => a.startDate.localeCompare(b.startDate)).map((p) => {
          const left = at(day(p.startDate));
          const late = p.progress < 100 && p.status !== 'Completed' && p.dueDate.slice(0, 10) < today;
          return (
            <div className="pm-timeline-row" key={p._id}>
              <button className="pm-link" aria-current={p._id === activeId || undefined} onClick={() => onOpen(p._id)}>{p.name}</button>
              <small className={late ? 'pm-overdue' : ''}>
                {label(p.startDate)} – {label(p.dueDate)} · {p.progress}%{late && ' · Overdue'}
              </small>
              <div className="pm-track" aria-hidden="true">
                <span className="plan" style={{ left: left + '%', width: Math.max(1, at(day(p.dueDate) + 86400000) - left) + '%' }} />
                <span className={late ? 'late' : p.progress === 100 ? 'done' : ''}
                  style={{ left: left + '%', width: (at(day(p.dueDate) + 86400000) - left) * p.progress / 100 + '%' }} />
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}
