import { useContext } from 'react';
import { AuthContext } from '../context/authContext';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { apiBase } from '../api';
import useQuietRefresh from '../components/useQuietRefresh';
export default function NotificationsPage() {
  const { user } = useContext(AuthContext);
  const [items, setItems] = useState([]),
    [error, setError] = useState(''),
    [loaded, setLoaded] = useState(false);
  async function load(signal) {
    const { data } = await axios.get(apiBase + '/api/workplace/notifications', { signal });
    if (!signal?.aborted) {
      setError('');
      setItems(data);
      setLoaded(true);
    }
  }
  useEffect(() => {
    const c = new AbortController();
    load(c.signal).catch(
      (e) => !c.signal.aborted && setError(e.response?.data?.message || 'Unable to load notifications'),
    );
    return () => c.abort();
  }, []);
  useQuietRefresh(() => load().catch(() => {}), loaded);
  async function read(item) {
    try {
      await axios.put(
        apiBase +
          (item.bulletinId
            ? '/api/workplace/bulletins/' + item.bulletinId
            : '/api/leaves/notifications/' + item.notificationId) +
          '/read',
      );
      window.dispatchEvent(new Event('inbox-update'));
      setItems((prev) => prev.filter((x) => x.id !== item.id));
    } catch (e) {
      setError(e.response?.data?.message || 'Unable to mark read');
    }
  }
  return (
    <section className="work-page">
      <header className="work-head">
        <h1>Notifications</h1>
        <div className="flow-row">
          <Link to="/bulletins">Notice board</Link>
          {user.role !== 'Employee' && (
            <Link className="btn btn-primary" to="/bulletins?new=1">
              New notification
            </Link>
          )}
        </div>
      </header>
      {error && (
        <p role="alert">
          {error}{' '}
          <button onClick={() => load().catch(() => setError('Unable to load notifications'))}>
            Retry
          </button>
        </p>
      )}
      <div className="work-panel">
        {!loaded && !error && <p>Opening notifications…</p>}
        {loaded && !items.length && <p>No current reminders.</p>}
        {items.map((item) => (
          <article className="work-item" key={item.id}>
            <div className="work-line">
              <strong>{item.title}</strong>
              {item.urgent && <span className="status-pill Rejected">Overdue</span>}
            </div>
            <p>{item.detail}</p>
            <div className="work-line">
              <Link to={item.to}>Open</Link>
              {(item.notificationId || item.bulletinId) && (
                <button className="secondary-action" onClick={() => read(item)}>
                  Mark read
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
