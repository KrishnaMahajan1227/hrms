import { useContext, useEffect, useState } from 'react';
import { workspaceMenu } from '../components/workspaceMenu.mjs';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { apiBase } from '../api';
import { AuthContext } from '../context/authContext';

export default function DashboardHome() {
  const { user } = useContext(AuthContext);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const response = await axios.get(apiBase + '/api/workplace/overview', { signal: controller.signal });
        setData(response.data); setError('');
      } catch { if (!controller.signal.aborted) setError('Unable to refresh the dashboard.'); }
    };
    refresh();
    const interval = setInterval(refresh, 60000);
    return () => { controller.abort(); clearInterval(interval); };
  }, []);
  const sections = workspaceMenu(user);
  const shortcuts = sections[0]?.links || [];
  const allowed = new Set(sections.flatMap(section => section.links.map(link => link.path)));
  return <section className="work-page home-overview"><header className="work-head"><div><small>{user.duty || user.role} workspace</small>
    <h1>Welcome back, {user.name.split(' ')[0]}.</h1></div></header>
    {error && <p className="alert alert-danger" role="alert">{error}</p>}
    {user.role !== 'Employee' && data && <section className="work-panel"><h2>Awaiting review</h2>
      <div className="review-queue">{[['/requests','Attendance requests', data.requests], ['/timesheets','Timesheets',data.sheets], ['/leaves','Leave requests',data.leaves]].filter(([path])=>allowed.has(path)).map(([path,label,count]) =>
      <Link key={path} to={path}><strong>{count}</strong><span>{label}</span></Link>)}</div></section>}
    {data?.serviceActions > 0 && <section className="work-panel"><h2>Service desk reminder</h2>
      <Link to="/service-desk?view=queue">{data.serviceActions} {data.serviceActions === 1 ? 'request needs' : 'requests need'} your attention</Link></section>}
    {user.employeeId && data && user.modules.includes('Timesheets') && ['Draft','Not started','Rejected'].includes(data.weekStatus) &&
      <div className="work-panel"><h2>Timesheet reminder</h2><Link to="/timesheets?view=mine">{data.weekStatus === 'Rejected' ? 'Revise your rejected timesheet' : 'Complete your timesheet for this week'}</Link></div>}
    <section className="work-panel home-shortcuts"><h2>{sections[0]?.title || 'Workspace'}</h2>
      <div className="work-tiles">{shortcuts.map(link =>
        <Link className="work-tile" to={link.to} key={link.path}>{link.label}<span aria-hidden="true">›</span></Link>)}</div>
    </section>
    <section className="work-panel mt-3"><div className="work-line"><h2>Notice board</h2><Link to="/bulletins">View board</Link></div>
      {!data && !error && <p>Loading updates…</p>}{data && !data.updates.length && <p>No current notices or reminders.</p>}
      {data?.updates.map(item => <article key={item._id} className="work-item"><small>{item.kind}</small><h3>{item.title}</h3><p>{item.body}</p></article>)}</section>
  </section>;
}
