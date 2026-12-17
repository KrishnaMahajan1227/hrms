import { useCallback, useContext, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Modal } from 'react-bootstrap';
import { BellRing, Megaphone, Plus } from 'lucide-react';
import axios from 'axios';
import { apiBase } from '../api';
import { AuthContext } from '../context/authContext';
import useQuietRefresh from '../components/useQuietRefresh';

const api = apiBase + '/api/workplace/bulletins';
const message = (e) => e.response?.data?.message || 'Could not reach the notice board. Try again.';
const fmt = (t) =>
  new Date(t).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
const groups = {
  People: 'Selected employees',
  Team: 'Reporting team',
  Department: 'Department',
  Project: 'Project team',
};
const updateInbox = () => window.dispatchEvent(new Event('inbox-update'));

function Composer({ onClose, onSuccess }) {
  const [choices, setChoices] = useState(null),
    [audience, setAudience] = useState('People'),
    [targets, setTargets] = useState([]);
  const [search, setSearch] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [attempt, retry] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    axios
      .get(api + '/audiences', { signal: c.signal })
      .then((r) => setChoices(r.data))
      .catch((e) => {
        if (!c.signal.aborted) setError(message(e));
      });
    return () => c.abort();
  }, [attempt]);
  const options = choices?.[audience] || [];
  const recipients = options.filter((p) => p.name.toLowerCase().includes(search.toLowerCase().trim()));
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const form = Object.fromEntries(new FormData(e.currentTarget));
    for (const key of ['publishAt', 'expiresAt'])
      if (form[key]) form[key] = new Date(form[key]).toISOString();
    setBusy(true);
    setError('');
    try {
      const { data } = await axios.post(api, { ...form, audience, targets });
      onSuccess(data);
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }
  return (
    <Modal show onHide={() => !busy && onClose()} scrollable centered size="lg">
      <Modal.Header closeButton>
        <Modal.Title>New notification</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <form className="suite-form" id="notice-compose" onSubmit={submit}>
          <label>
            Type
            <select name="kind">
              <option>Notice</option>
              <option>Reminder</option>
            </select>
          </label>
          <label>
            Send to
            <select
              aria-label="Send to"
              value={audience}
              onChange={(e) => {
                setAudience(e.target.value);
                setTargets([]);
                setSearch('');
              }}
            >
              {Object.entries(groups).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
              <optgroup label="Company and roles">
                {choices?.roles.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </optgroup>
            </select>
          </label>
          {choices && groups[audience] && (
            <fieldset className="full pick-list">
              <legend>
                {groups[audience]} · {targets.length} selected
              </legend>
              <input
                type="search"
                aria-label="Find recipients"
                placeholder="Search by name"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <div>
                {!recipients.length && <small>No matches available.</small>}
                {recipients.map((p) => (
                  <label key={p.id}>
                    <input
                      type="checkbox"
                      checked={targets.includes(p.id)}
                      onChange={(e) =>
                        setTargets(
                          e.target.checked ? [...targets, p.id] : targets.filter((id) => id !== p.id),
                        )
                      }
                    />
                    {p.name}
                  </label>
                ))}
              </div>
              <small>Recipients are selected now, including for scheduled messages.</small>
            </fieldset>
          )}
          {audience === 'Everyone' && (
            <p className="full mb-0">Everyone in this company will see this message.</p>
          )}
          <label className="full">
            Title
            <input name="title" maxLength={120} required />
          </label>
          <label className="full">
            Message
            <textarea rows={4} name="body" maxLength={2500} required />
          </label>
          <label>
            Publish at (blank for now)
            <input type="datetime-local" name="publishAt" />
          </label>
          <label>
            Expires at (optional)
            <input type="datetime-local" name="expiresAt" />
          </label>
        </form>
      </Modal.Body>
      <Modal.Footer>
        {error && (
          <div className="me-auto text-danger" role="alert">
            {error}{' '}
            {!choices && (
              <button
                className="btn btn-link"
                onClick={() => {
                  setError('');
                  retry((n) => n + 1);
                }}
              >
                Retry
              </button>
            )}
          </div>
        )}
        <button type="button" className="btn btn-light" disabled={busy} onClick={onClose}>
          Cancel
        </button>
        <button
          form="notice-compose"
          type="submit"
          className="btn btn-primary"
          disabled={busy || !choices || (!!groups[audience] && !targets.length)}
        >
          {busy ? 'Saving…' : 'Publish notification'}
        </button>
      </Modal.Footer>
    </Modal>
  );
}
export default function Bulletins() {
  const { user } = useContext(AuthContext);
  const publisher = ['Admin', 'HR', 'Manager'].includes(user.role);
  const [params, setParams] = useSearchParams();
  const focus = params.get('notice'),
    sent = publisher && params.get('view') === 'sent';
  const [compose, open] = useState(publisher && params.has('new'));
  const [items, setItems] = useState([]),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [success, setSuccess] = useState(''),
    [attempt, retry] = useState(0);
  const load = useCallback(
    async (signal) => {
      const { data } = await axios.get(api, { params: sent ? { view: 'sent' } : {}, signal });
      if (signal?.aborted) return;
      setItems(data);
      setError('');
    },
    [sent],
  );
  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    setItems([]);
    load(c.signal)
      .catch((e) => !c.signal.aborted && setError(message(e)))
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [load, attempt]);
  useQuietRefresh(() => load().catch((e) => setError(message(e))), !loading && !compose);
  const found = items.some((i) => i._id === focus);
  useEffect(() => {
    if (focus && !loading && found) {
      document.getElementById('notice-' + focus)?.scrollIntoView({ block: 'nearest' });
      axios
        .put(api + '/' + focus + '/read')
        .then(updateInbox)
        .catch((e) => setError(message(e)));
    }
  }, [focus, loading, found]);
  async function remove(id) {
    if (!window.confirm('Remove this notice from the board and all inboxes?')) return;
    try {
      await axios.delete(api + '/' + id);
      setItems((list) => list.filter((r) => r._id !== id));
      updateInbox();
      setSuccess('Notice removed.');
    } catch (e) {
      setError(message(e));
    }
  }
  return (
    <section className="flow-page">
      <header className="flow-head">
        <div>
          <h1>Notice board</h1>
          <p>Company updates, team notices and reminders.</p>
        </div>
        {publisher && (
          <button className="btn btn-primary" onClick={() => open(true)}>
            <Plus size={17} /> New notification
          </button>
        )}
      </header>
      <div className="flow-switch">
        <button aria-pressed={!sent} onClick={() => setParams({})}>
          For me
        </button>
        {publisher && (
          <button aria-pressed={sent} onClick={() => setParams({ view: 'sent' })}>
            {user.role === 'Manager' ? 'Sent & scheduled' : 'Manage notices'}
          </button>
        )}
        <Link to="/notifications">Notifications</Link>
      </div>
      {error && (
        <p role="alert" className="alert alert-danger">
          {error}{' '}
          <button className="btn btn-light" onClick={() => retry((n) => n + 1)}>
            Retry
          </button>
        </p>
      )}
      {success && (
        <p role="status" className="alert alert-success">
          {success}
        </p>
      )}
      {!error && !items.length && (
        <div className="flow-box">{loading ? 'Loading notices…' : 'No notices to show.'}</div>
      )}
      {items.map((n) => (
        <article
          id={'notice-' + n._id}
          className={'flow-box notice-item' + (focus === n._id ? ' highlight' : '')}
          key={n._id}
        >
          <div className="flow-row">
            <small>
              {n.kind === 'Notice' ? <Megaphone size={16} /> : <BellRing size={16} />} {n.kind} ·{' '}
              {groups[n.audience] || n.audience}
              {sent && n.recipientCount ? ' · ' + n.recipientCount + ' recipients' : ''}
            </small>
            <small>
              {new Date(n.publishAt) > new Date()
                ? 'Scheduled · '
                : n.expiresAt && new Date(n.expiresAt) <= new Date()
                  ? 'Expired · '
                  : ''}
              {fmt(n.publishAt)}
            </small>
          </div>
          <h2>{n.title}</h2>
          <p>{n.body}</p>
          <div className="flow-row">
            <small>
              {n.author?.name}
              {n.expiresAt ? ' · Ends ' + fmt(n.expiresAt) : ''}
            </small>
            {sent && (
              <button className="btn btn-sm btn-outline-danger" onClick={() => remove(n._id)}>
                Remove
              </button>
            )}
          </div>
        </article>
      ))}
      {compose && (
        <Composer
          onClose={() => {
            open(false);
            if (params.has('new')) setParams({}, { replace: true });
          }}
          onSuccess={(row) => {
            open(false);
            setParams({ view: 'sent' }, { replace: true });
            retry((n) => n + 1);
            updateInbox();
            setSuccess(
              new Date(row.publishAt) > new Date()
                ? 'Notification scheduled.'
                : 'Notification published.',
            );
          }}
        />
      )}
    </section>
  );
}
