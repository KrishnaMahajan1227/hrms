import { useContext, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { apiBase } from '../api';
import ProtectedRoute from '../components/ProtectedRoute';
import { AuthContext } from '../context/authContext';
import '../styles/TimesheetPage.css';

const url = apiBase + '/api/timesheets';
const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const fields = ['project', 'task', 'hours', 'notes'];
const labels = { project:'Project', task:'Task', hours:'Hours', notes:'Notes' };
const blank = day => ({ day, project:'', task:'', hours:'', notes:'' });
const localDate = date => [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
function shift(date, days) {
  const result = new Date(date + 'T12:00:00');
  result.setDate(result.getDate() + days);
  return localDate(result);
}
function monday(date) {
  const daysSinceMonday = (new Date(date + 'T12:00:00').getDay() + 6) % 7;
  return shift(date, -daysSinceMonday);
}
const displayDate = date => new Date(date + 'T12:00:00').toLocaleDateString('en-GB', { day:'numeric', month:'short' });
function weekEntries(saved = []) {
  return days.flatMap((_, day) => {
    const rows = saved.filter(row => row.day === day);
    return rows.length ? rows.map(row => ({ ...row, hours: String(row.hours || '') })) : [blank(day)];
  });
}
const hoursLabel = hours => Number(Number(hours || 0).toFixed(2)) + ' h';

function Status({ value }) {
  return <span className={'status-pill ' + value}>{value}</span>;
}

function TimesheetWorkspace() {
  const { user } = useContext(AuthContext);
  const [params,setParams] = useSearchParams();
  const canReview = ['Admin','HR','Manager'].includes(user.role);
  const mine = !canReview || (params.get('view') === 'mine' && Boolean(user.employeeId));
  const [week,setWeek] = useState(() => monday(localDate(new Date())));
  const [rows,setRows] = useState([]);
  const [entries,setEntries] = useState(weekEntries);
  const [employee,setEmployee] = useState('');
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState(false);
  const [loaded,setLoaded] = useState(false);
  const [loadAttempt,retry] = useState(0);
  const [dirty,setDirty] = useState(false);
  const [rejectId,setRejectId] = useState(null);
  const [reason,setReason] = useState('');
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');

  useEffect(() => {
    const request = new AbortController();
    setLoading(true); setLoaded(false); setRows([]); setDirty(false); setMessage(''); setError('');
    setRejectId(null); setReason(''); setEmployee('');
    const query = { weekStart:week };
    if (mine && user.employeeId) query.employeeId = user.employeeId;
    async function load() {
      try {
        if (mine && !user.employeeId) throw new Error('Ask HR to link your employee profile to use weekly timesheets.');
        const response = await axios.get(url, { params:query, signal:request.signal });
        if (request.signal.aborted) return;
        setRows(response.data); setEntries(weekEntries(mine ? response.data[0]?.entries : [])); setLoaded(true);
      } catch (e) {
        if (!request.signal.aborted) setError(e.response?.data?.message || e.message || 'Unable to load this week.');
      } finally { if (!request.signal.aborted) setLoading(false); }
    }
    load();
    return () => request.abort();
  }, [week,mine,user.employeeId,loadAttempt]);

  const sheet = mine ? rows[0] : null;
  const status = sheet?.status || 'Draft';
  const locked = !loaded || saving || ['Approved','Pending'].includes(status);
  const total = entries.reduce((sum,row) => sum + Number(row.hours || 0),0);
  const reviewRows = rows.filter(row => !employee || row.employeeId?._id === employee)
    .sort((a,b) => Number(b.status==='Pending')-Number(a.status==='Pending') || (a.employeeId?.name || '').localeCompare(b.employeeId?.name || ''));
  const people = [...new Map(rows.filter(row=>row.employeeId).map(row=>[row.employeeId._id,row.employeeId.name]))]
    .sort((a,b)=>a[1].localeCompare(b[1]));
  function update(next) { setEntries(next); setDirty(true); setMessage(''); }
  function mayLeaveWeek() { return !dirty || window.confirm('Discard unsaved changes to this week?'); }
  function changeWeek(value) {
    if (value && monday(value)!==week && mayLeaveWeek()) setWeek(monday(value));
  }
  async function save(nextStatus) {
    if (locked) return;
    setError(''); setMessage('');
    const daily = Array(7).fill(0);
    const data = entries.map(row => ({ ...row, hours:Number(row.hours || 0) }));
    data.forEach(row => { daily[row.day] += row.hours; });
    if (data.some(row=>!Number.isFinite(row.hours) || row.hours<0) || daily.some(sum=>sum>24)) {
      setError('Each day must total between 0 and 24 hours.'); return;
    }
    if (nextStatus==='Pending' && total<=0) { setError('Enter hours before submitting this week.'); return; }
    setSaving(true);
    try {
      const {data:result} = await axios.post(url+'/upsert',{weekStart:week, entries:data, status:nextStatus});
      setRows([result]); setDirty(false); setMessage(nextStatus==='Draft'?'Draft saved.':'Week submitted for review.');
    } catch (e) { setError(e.response?.data?.message || 'Unable to save this week.'); }
    finally { setSaving(false); }
  }
  async function decide(id, nextStatus) {
    setSaving(true); setError(''); setMessage('');
    try {
      const {data:result} = await axios.put(url+'/'+id+'/status',{status:nextStatus,rejectReason:nextStatus==='Rejected'?reason.trim():''});
      setRows(previous=>previous.map(row=>row._id===id?{...row,status:result.status,rejectReason:result.rejectReason}:row));
      setRejectId(null); setReason(''); setMessage(nextStatus==='Approved'?'Timesheet approved.':'Timesheet returned to employee.');
    } catch(e) { setError(e.response?.data?.message || 'Unable to record this decision.'); }
    finally { setSaving(false); }
  }

  return <section className="ts-pro">
    <header className="ts-heading"><h1>Timesheets</h1>
      {canReview && user.employeeId && <div className="ts-tabs" aria-label="Timesheet view">
        {[[false,'Team timesheets'],[true,'My timesheet']].map(([personal,label])=>
          <button key={label} disabled={saving} aria-pressed={mine===personal} onClick={()=>{
            if (personal!==mine && mayLeaveWeek()) setParams(personal?{view:'mine'}:{},{replace:true});
          }}>{label}</button>)}
      </div>}
    </header>
    <div className="ts-panel">
      <div className="ts-toolbar">
        <div><h2>{mine?'My week':'Team review'}</h2><span>{displayDate(week)} – {displayDate(shift(week,6))}, {shift(week,6).slice(0,4)}</span></div>
        <div className="ts-week">
          <button aria-label="Previous week" disabled={saving} onClick={()=>changeWeek(shift(week,-7))}>‹</button>
          <input type="date" aria-label="Week containing" value={week} disabled={saving} onChange={e=>changeWeek(e.target.value)}/>
          <button aria-label="Next week" disabled={saving} onClick={()=>changeWeek(shift(week,7))}>›</button>
        </div>
      </div>
      {error && <div className="ts-feedback ts-error" role="alert">{error} {!loaded && !loading && <button onClick={()=>retry(n=>n+1)}>Retry</button>}</div>}
      {message && <p className="ts-feedback" role="status">{message}</p>}
      {loading && <p className="ts-empty" role="status">Loading week…</p>}
      {loaded && mine && <>
        <div className="ts-summary"><Status value={status}/><span>Weekly total <strong>{hoursLabel(total)}</strong></span></div>
        {sheet?.rejectReason && <p className="ts-feedback ts-error">Reviewer feedback · {sheet.rejectReason}</p>}
        <div className="ts-grid-head" aria-hidden="true"><span>Day</span>{fields.map(f=><span key={f}>{labels[f]}</span>)}<span/></div>
        {entries.map((row,index)=>{
          const first = entries[index-1]?.day!==row.day;
          const last = entries[index+1]?.day!==row.day;
          return <div className="ts-entry" key={row.day+'-'+index} role="group" aria-label={days[row.day]+' entry'}>
            <div className="ts-day"><strong>{days[row.day]}</strong><small>{displayDate(shift(week,row.day))}</small></div>
            {fields.map(field=><label key={field} className={'ts-field ts-'+field}><span>{labels[field]}</span>
              <input type={field==='hours'?'number':'text'} min={field==='hours'?0:undefined} max={field==='hours'?24:undefined}
                step={field==='hours'?'any':undefined} aria-label={days[row.day]+' '+labels[field]}
                value={row[field] ?? ''} placeholder={field==='hours'?'0':labels[field]} disabled={locked}
                onChange={e=>update(entries.map((entry,i)=>i===index?{...entry,[field]:e.target.value}:entry))}/>
            </label>)}
            {!locked && <div className="ts-row-actions">
              {last && <button aria-label={'Add entry for '+days[row.day]} disabled={entries.length>=100}
                onClick={()=>update([...entries.slice(0,index+1),blank(row.day),...entries.slice(index+1)])}>+ Entry</button>}
              {!first && <button aria-label={'Remove entry for '+days[row.day]}
                onClick={()=>update(entries.filter((_,i)=>i!==index))}>Remove</button>}
            </div>}
          </div>;
        })}
        {!['Pending','Approved'].includes(status) && <footer className="ts-footer">
          <button disabled={saving} onClick={()=>save('Draft')}>Save draft</button>
          <button className="ts-primary" disabled={saving} onClick={()=>save('Pending')}>Submit week</button>
        </footer>}
      </>}
      {loaded && !mine && <>
        <div className="ts-review-tools"><span>{rows.filter(row=>row.status==='Pending').length} awaiting review</span>
          <label>Employee <select value={employee} onChange={e=>{setEmployee(e.target.value);setRejectId(null);setReason('');}}>
            <option value="">All employees</option>{people.map(([id,name])=><option value={id} key={id}>{name}</option>)}</select></label></div>
        {reviewRows.length===0 && <p className="ts-empty">No timesheets for this week.</p>}
        {reviewRows.map(row=><article key={row._id} className="ts-review">
          <div className="ts-review-line"><strong>{row.employeeId?.name || 'Employee'}</strong><span>{hoursLabel(row.totalHours)}</span><Status value={row.status}/></div>
          <details><summary>View entries</summary>{row.entries.filter(e=>Number(e.hours)>0 || e.project || e.task || e.notes).map((e,i)=>
            <div className="ts-detail" key={i}><strong>{days[e.day]}</strong><span>{[e.project,e.task,e.notes].filter(Boolean).join(' · ') || 'Hours logged'}</span><b>{hoursLabel(e.hours)}</b></div>)}</details>
          {row.rejectReason && <p className="ts-reason">Reviewer feedback · {row.rejectReason}</p>}
          {row.status==='Pending' && row.employeeId?._id!==user.employeeId && (rejectId===row._id?
            <form className="ts-decision" onSubmit={e=>{e.preventDefault();if(reason.trim()) decide(row._id,'Rejected');}}>
              <label>Reason for rejection<input required autoFocus value={reason} onChange={e=>setReason(e.target.value)}/></label>
              <button disabled={saving || !reason.trim()}>Confirm rejection</button><button type="button" disabled={saving} onClick={()=>setRejectId(null)}>Cancel</button>
            </form>:
            <div className="ts-review-actions"><button disabled={saving} className="ts-primary" onClick={()=>decide(row._id,'Approved')}>Approve</button>
              <button disabled={saving} onClick={()=>{setRejectId(row._id);setReason('');}}>Reject</button></div>)}
        </article>)}
      </>}
    </div>
  </section>;
}

export default function TimesheetPage() {
  return <ProtectedRoute roles={['Employee','HR','Manager','Admin']} modules={['Timesheets']}><TimesheetWorkspace/></ProtectedRoute>;
}
