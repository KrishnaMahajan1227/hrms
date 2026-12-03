import NewPassword from '../components/NewPassword';
import { useCallback, useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { apiBase } from '../api';
import { AuthContext } from '../context/authContext';

const url = path => apiBase + '/api/' + path;
const dateText = date => new Date(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const timeText = value => new Date(value).toLocaleString('en-IN', { day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' });
const errorText = error => error.response?.data?.message || 'Could not complete the request. Please try again.';

function Field({ label, children }) {
  return <label className="work-field"><span>{label}</span>{children}</label>;
}

function AccessRow({ row, managers, profiles, admin, save, reset }) {
  const [role, setRole] = useState(row.userId.duty || row.userId.role);
  const [manager, setManager] = useState(row.managerUserId || '');
  const [disabled, setDisabled] = useState(!!row.userId.disabled);
  const [busy, setBusy] = useState(false);
  const changed = role !== (row.userId.duty || row.userId.role) || manager !== (row.managerUserId || '') || disabled !== !!row.userId.disabled;
  return <form className="access-row" onSubmit={async event => {
    event.preventDefault(); setBusy(true);
    const assignment = profiles.find(item => item.name === role);
    try { await save(row._id, { role: assignment?.role || role, duty:assignment?.name || '', managerUserId: manager, disabled }); } finally { setBusy(false); }
  }}>
    <div><strong>{row.name}</strong><small>{row.email}</small></div>
    <Field label="Role"><select value={role} disabled={!admin} onChange={e => setRole(e.target.value)}>
      {['Employee','Manager','HR',...profiles.map(p => p.name)].map(r => <option key={r}>{r}</option>)}</select></Field>
    <Field label="Reporting manager"><select value={manager} onChange={e => setManager(e.target.value)}>
      <option value="">Unassigned</option>{managers.filter(m => m.userId._id !== row.userId._id).map(m =>
        <option key={m._id} value={m.userId._id}>{m.name}</option>)}</select></Field>
    <Field label="Account"><select disabled={!admin} value={disabled ? 'Disabled' : 'Active'} onChange={e => setDisabled(e.target.value === 'Disabled')}>
      <option>Active</option><option>Disabled</option></select></Field>
    <div className="work-line"><button disabled={busy || !changed}>Save</button>
      {admin && !row.userId.disabled && <button type="button" className="secondary-action" onClick={() => reset(row)}>Reset password</button>}</div>
  </form>;
}

export default function Workplace({ section }) {
  const { user, logout } = useContext(AuthContext);
  const staff = ['Admin','HR'].includes(user.role);
  const [rows, setRows] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [kind, setKind] = useState('Regularisation');
  const [error, setError] = useState('');
  const [credential, setCredential] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!staff || !['directory','bulletins'].includes(section)) return;
    const controller = new AbortController();
    axios.get(url('workplace/profiles'), { signal:controller.signal }).then(r => setProfiles(r.data))
      .catch(e => { if (!controller.signal.aborted) setError(errorText(e)); });
    return () => controller.abort();
  }, [staff, section]);
  const load = useCallback(async signal => {
    if (section === 'password') return;
    const { data } = await axios.get(url('workplace/' + section), { signal });
    setRows(data);
    if (section === 'requests' && user.employeeId) {
      const response = await axios.get(url('workplace/optional-holidays'), { signal });
      setHolidays(response.data);
    }
  }, [section, user.employeeId]);
  useEffect(() => {
    const controller = new AbortController();
    setError(''); setMessage(''); setRows([]); setLoading(true);
    load(controller.signal).catch(e => { if (!controller.signal.aborted) setError(errorText(e)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [load]);
  // Scheduled notices become visible while the board is open.
  useEffect(() => {
    if (section !== 'bulletins') return;
    const controller = new AbortController();
    const timer = setInterval(() => load(controller.signal).catch(() => {}), 60000);
    return () => { clearInterval(timer); controller.abort(); };
  }, [section, load]);

  async function action(operation, success, after) {
    setBusy(true); setError(''); setMessage('');
    try {
      await operation();
      if (after) after();
      await load(); setMessage(success);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const payload = Object.fromEntries(new FormData(form));
    for (const key of ['clockIn','clockOut','publishAt','expiresAt']) {
      if (payload[key]) payload[key] = new Date(payload[key]).toISOString();
    }
    if (section === 'password') {
      if (payload.password !== payload.confirm) { setError('The new passwords do not match'); return; }
      return action(() => axios.post(url('auth/password'), payload), 'Password changed', logout);
    }
    action(() => axios.post(url('workplace/' + section), payload), section === 'requests' ? 'Request submitted' : 'Bulletin saved', () => form.reset());
  }
  const title = { requests:'Attendance requests', bulletins:'Notice board', directory:'Team access', password:'Change password' }[section];
  const managers = section === 'directory' ? rows.filter(row => row.userId?.role === 'Manager' && !row.userId.disabled) : [];
  return <section className="work-page">
    <header className="work-head"><h1>{title}</h1></header>
    {credential && <div className="work-panel" role="status">Seven-day initial password for {credential.name}<p><code>{credential.password}</code></p><button onClick={() => setCredential('')}>Dismiss</button></div>}
    {error && <p role="alert" className="alert alert-danger">{error}</p>}
    {message && <p role="status" className="alert alert-success">{message}</p>}
    {loading && <p role="status">Loading…</p>}
    {section === 'requests' && <>
      {user.employeeId && <form onSubmit={submit} className="work-panel work-form">
        <h2>New request</h2>
        <Field label="Request type"><select name="kind" value={kind} onChange={e => setKind(e.target.value)}>
          <option>Regularisation</option><option>Optional holiday</option></select></Field>
        {kind === 'Regularisation' ? <>
          <Field label="Correct clock-in"><input type="datetime-local" name="clockIn" required /></Field>
          <Field label="Correct clock-out"><input type="datetime-local" name="clockOut" required /></Field>
        </> : <Field label="Optional holiday"><select name="holidayId" required defaultValue="">
          <option value="">{holidays.length ? 'Select a date' : 'No upcoming optional holidays'}</option>
          {holidays.map(h => <option key={h._id} value={h._id}>{h.name} · {dateText(h.date)}</option>)}</select></Field>}
        <Field label="Reason"><textarea name="reason" required maxLength="1000"/></Field>
        <button disabled={busy}>Submit request</button>
      </form>}
      <div className="work-panel"><h2>Request history</h2>
        {!loading && !rows.length && <p>No attendance requests yet.</p>}
        {rows.map(r => <article className="work-item" key={r._id}>
          <div className="work-line"><strong>{r.employeeId?.name} · {r.kind}</strong><span className={'status-pill ' + r.status}>{r.status}</span></div>
          <small>{r.clockIn ? timeText(r.clockIn) + ' – ' + timeText(r.clockOut) : dateText(r.date)}</small>
          <p>{r.reason}</p>{r.reviewedBy && <small>{r.reviewedBy.name} · {r.decisionNote || r.status}</small>}
          {r.status === 'Pending' && r.employeeId?._id === user.employeeId && <button disabled={busy} className="secondary-action"
            onClick={() => action(() => axios.post(url('workplace/requests/' + r._id + '/withdraw')), 'Request withdrawn')}>Withdraw request</button>}
          {user.role !== 'Employee' && r.employeeId?._id !== user.employeeId && r.status === 'Pending' &&
            <form className="decision-form" onSubmit={e => {
              e.preventDefault();
              const status = e.nativeEvent.submitter.value;
              const decisionNote = new FormData(e.currentTarget).get('decisionNote');
              action(() => axios.put(url('workplace/requests/' + r._id), { status, decisionNote }), 'Decision recorded');
            }}>
              <input name="decisionNote" aria-label="Decision note" placeholder="Decision note (required for rejection)" maxLength="1000"/>
              <button value="Approved" disabled={busy}>Approve</button><button value="Rejected" className="secondary-action" disabled={busy}>Reject</button>
            </form>}
        </article>)}</div>
    </>}
    {section === 'bulletins' && <>
      {staff && <form className="work-panel work-form" onSubmit={submit}><h2>Publish an update</h2>
        <Field label="Type"><select name="kind"><option>Notice</option><option>Reminder</option></select></Field>
        <Field label="Audience"><select name="audience">{['Everyone','Employee','Manager','HR','Admin',...profiles.map(p => p.name)].map(a => <option key={a}>{a}</option>)}</select></Field>
        <Field label="Publish at"><input type="datetime-local" name="publishAt"/></Field>
        <Field label="Expires at"><input type="datetime-local" name="expiresAt"/></Field>
        <Field label="Title"><input name="title" required maxLength="120"/></Field>
        <Field label="Message"><textarea name="body" required maxLength="2500"/></Field>
        <button disabled={busy}>Publish update</button>
      </form>}
      <div className="work-panel"><h2>Updates</h2>{!loading && !rows.length && <p>No notices or reminders yet.</p>}
        {rows.map(r => <article className="work-item" key={r._id}>
          <small>{r.kind} · {r.audience} · {timeText(r.publishAt)}{new Date(r.publishAt) > new Date() ? ' · Scheduled' : ''}{r.expiresAt && new Date(r.expiresAt) <= new Date() ? ' · Expired' : ''}</small>
          <h3>{r.title}</h3><p>{r.body}</p><small>{r.author?.name}</small>
          {staff && <button className="secondary-action" disabled={busy} onClick={() => {
            if (window.confirm('Remove this update?')) action(() => axios.delete(url('workplace/bulletins/' + r._id)), 'Update removed');
          }}>Remove</button>}
        </article>)}</div>
    </>}
    {section === 'directory' && <div className="work-panel"><div className="work-line"><h2>Roles and reporting lines</h2><Link to="/employees">Manage employees</Link></div>
      {!loading && !rows.length && <p>Add an employee to assign access.</p>}
      {rows.filter(r => r.userId && r.userId._id !== user._id && r.userId.role !== 'Admin' && (user.role === 'Admin' || r.userId.role === 'Employee')).map(r =>
        <AccessRow key={r._id + r.userId.role + r.userId.duty + r.managerUserId + !!r.userId.disabled} row={r} managers={managers} profiles={profiles} admin={user.role === 'Admin'}
          reset={async row => {
            if (!window.confirm('Reset the password and sign out ' + row.name + '?')) return;
            try {
              const response = await axios.post(url('workplace/directory/' + row._id + '/reset-password'));
              setCredential({ name: row.name, password: response.data.temporaryPassword });
            } catch (e) { setError(errorText(e)); }
          }} save={(id, data) => action(() => axios.put(url('workplace/directory/' + id), data), 'Access updated')}/>)}</div>}
    {section === 'password' && <form className="work-panel work-form" onSubmit={submit}>
      <Field label="Current password"><input type="password" autoComplete="current-password" name="currentPassword" required/></Field>
      <NewPassword/>
      <Field label="Confirm new password"><input type="password" autoComplete="new-password" name="confirm" required/></Field>
      <button disabled={busy}>Change password and sign out</button>
    </form>}
  </section>;
}
