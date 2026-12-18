import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { useSearchParams } from 'react-router-dom';
import { apiBase } from '../api';
import { AuthContext } from '../context/authContext';

const url = apiBase + '/api/operations/';
const expense = 'Expense claim';
const formatDate = value => new Date(value).toLocaleString('en-IN',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
const money = new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
const labels = { 'In progress':'Take ownership', Resolved:'Resolve request', Approved:'Approve claim', Rejected:'Reject claim',
  Reimbursed:'Record reimbursement', Returned:'Return to employee', Withdrawn:'Withdraw request' };

function Field({ label, children }) {
  return <label className="work-field"><span>{label}</span>{children}</label>;
}

function CaseRow({ row, busy, change }) {
  const [selected, setSelected] = useState(row.actions[0] || '');
  const needsNote = ['Resolved','Rejected','Reimbursed','Returned'].includes(selected);
  return <article className="work-item">
    <div className="work-line"><h3>{row.subject}</h3><span className={'status-pill '+row.status}>{row.status}</span></div>
    <small>{row.category} · {row.employeeId?.name} · {formatDate(row.createdAt)}</small>
    <p>{row.description}</p>
    {row.category === expense && <p><strong>{money.format(row.amountPaise / 100)}</strong> · {new Date(row.spentOn).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'})}
      {row.receipt && <> · <a href={row.receipt} target="_blank" rel="noreferrer">View receipt</a></>}</p>}
    {row.handler && <small>Handled by {row.handler.name}</small>}
    <details className="case-history"><summary>Request history</summary><ol>{row.events.map((entry,i) =>
      <li key={i}><strong>{entry.status}</strong> · {entry.by?.name || 'Staff member'} · {formatDate(entry.at)}
        {entry.note && <p>{entry.note}</p>}</li>)}</ol></details>
    {row.actions.length > 0 && <form className="work-form case-actions" onSubmit={event => {
      event.preventDefault(); change(row._id,selected,new FormData(event.currentTarget).get('note') || '');
    }}>
      <Field label="Action"><select value={selected} onChange={e => setSelected(e.target.value)}>
        {row.actions.map(action => <option key={action} value={action}>{labels[action]}</option>)}
      </select></Field>
      <Field label={selected==='Reimbursed'?'Payment reference':needsNote?'Decision note':'Note (optional)'}>
        <input name="note" maxLength="600" required={needsNote}/></Field>
      <button disabled={busy}>Save action</button>
    </form>}
  </article>;
}

function Insights({ data }) {
  const people = data.teams.reduce((sum,row) => sum+row.count,0);
  const metrics = [['Active employees',people],['Pending timesheets',data.sheets],['Leave awaiting review',data.leaves],
    ['Open service requests',data.cases.reduce((sum,row)=>sum+row.count,0)]];
  return <>
    <p className="text-muted">Updated {formatDate(data.asOf)}</p>
    <div className="ops-metrics">{metrics.map(([name,value]) => <section className="work-panel" key={name}><strong>{value}</strong><span>{name}</span></section>)}</div>
    <div className="ops-breakdowns">{[['Employees by department',data.teams],['Attendance recorded today',data.time],['Open requests by category',data.cases]].map(([name,rows]) =>
      <section className="work-panel" key={name}><h2>{name}</h2>{rows.length ? <dl>{rows.map(row =>
        <div key={row._id}><dt>{row._id || 'Unassigned'}</dt><dd>{row.count}</dd></div>)}</dl> : <p>No records yet.</p>}</section>)}</div>
  </>;
}

export default function Operations({ section }) {
  const { user } = useContext(AuthContext);
  const [params,setParams] = useSearchParams();
  const view = params.get('view') === 'queue' ? 'queue' : 'mine';
  const [filter,setFilter] = useState('all');
  const [data,setData] = useState(null);
  const [category,setCategory] = useState('HR enquiry');
  const [busy,setBusy] = useState(false);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const request = useRef(null);
  const submissionKey = useRef(null);
  const load = useCallback(async (before, fresh = false) => {
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    setLoading(true);
    try {
      const { data:result } = await axios.get(url+section, { fresh, params:{view,status:filter,before}, signal:controller.signal });
      if (!controller.signal.aborted) setData(previous => before ? {...result,items:[...previous.items,...result.items]} : result);
    } catch (e) {
      if (!controller.signal.aborted) setError(e.response?.data?.message || 'Unable to load this workspace.');
    } finally { if (!controller.signal.aborted) setLoading(false); }
  },[section,view,filter]);
  useEffect(() => {
    setData(null); setError(''); setNotice(''); load();
    return () => request.current?.abort();
  },[load]);
  async function change(operation,message,onSuccess) {
    setError(''); setNotice(''); setBusy(true);
    try { await operation(); onSuccess?.(); await load(); setNotice(message); }
    catch (e) { setError(e.response?.data?.message || 'The update could not be saved.'); }
    finally { setBusy(false); }
  }
  const isCases = section === 'cases';
  return <section className="work-page"><header className="work-head"><h1>{{cases:'Employee service desk',audit:'Audit log',insights:'Workforce overview'}[section]}</h1>
    <button className="secondary-action" disabled={loading || busy} onClick={() => {setError('');load(undefined,true);}}>Refresh</button></header>
    {error && <p role="alert" className="alert alert-danger">{error}</p>}
    {notice && <p role="status" className="alert alert-success">{notice}</p>}
    {loading && !data && <small role="status">Loading…</small>}
    {section==='insights' && data && <Insights data={data}/>}
    {section==='audit' && data && <section className="work-panel"><h2>Recorded activity</h2>
      {data.items.length===0 && <p>No activity recorded yet.</p>}
      {data.items.map(row => <article key={row._id} className="work-item"><strong>{row.action}</strong>
        <small>{row.userId?.name || 'Staff member'} · {formatDate(row.createdAt)}</small></article>)}</section>}
    {isCases && <>
      {user.employeeId && view==='mine' && <details className="work-panel case-compose"><summary>New request or expense claim</summary>
        <form className="work-form" onSubmit={event => {
          event.preventDefault(); const form=event.currentTarget;
          const values=Object.fromEntries(new FormData(form));
          submissionKey.current ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), byte=>byte.toString(16).padStart(2,'0')).join('');
          change(() => axios.post(url+'cases',{...values,requestKey:submissionKey.current}),'Request submitted.',() => {submissionKey.current=null;form.reset();setCategory('HR enquiry');form.closest('details').open=false;});
        }}>
          <Field label="Category"><select name="category" value={category} onChange={e=>setCategory(e.target.value)}>
            {(data?.categories||['HR enquiry']).map(name => <option key={name}>{name}</option>)}</select></Field>
          <Field label="Subject"><input name="subject" maxLength={120} required/></Field>
          {category===expense && <><Field label="Amount (INR)"><input name="amount" type="number" step=".01" min=".01" max="99999999.99" required/></Field>
            <Field label="Expense date"><input name="spentOn" type="date" required/></Field>
            <Field label="Receipt link (optional)"><input name="receipt" type="url" placeholder="https://" maxLength={600}/></Field></>}
          <Field label="Details"><textarea name="description" maxLength={2000} required/></Field>
          <button disabled={busy || loading}>Submit request</button>
        </form></details>}
      <section className="work-panel"><div className="work-line case-toolbar"><h2>Requests</h2>
        <div><Field label="View"><select aria-label="Request view" value={view} onChange={e=>setParams(e.target.value==='queue'?{view:'queue'}:{},{replace:true})}>
          <option value="mine">My requests</option>{(data?.hasQueue || view==='queue') && <option value="queue">Team queue</option>}</select></Field>
          <Field label="Status"><select aria-label="Request status" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All statuses</option><option value="active">Active only</option></select></Field></div></div>
        {data?.items.length===0 && <p>No requests in this view.</p>}
        {data?.items.map(row => <CaseRow key={row._id+row.status} row={row} busy={busy || loading}
          change={(id,status,note)=>change(()=>axios.put(url+'cases/'+id,{status,note}),'Request updated.')}/>)}</section>
    </>}
    {data?.next && <button disabled={loading || busy} className="secondary-action" onClick={()=>load(data.next)}>Load older records</button>}
  </section>;
}
