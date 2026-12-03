import { useCallback, useContext, useEffect, useState } from 'react';
import axios from 'axios';
import { apiBase } from '../api';
import { AuthContext } from '../context/authContext';

export default function ExitClearance() {
  const { user } = useContext(AuthContext);
  const staff=['HR','Admin'].includes(user.role);
  const [people,setPeople]=useState([]);
  const [page,setPage]=useState(null);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const url=apiBase+'/api/exits';
  const load=useCallback(async (before,signal) => {
    const {data}=await axios.get(url,{params:{before},signal});
    setPage(prev=>before?{...data,items:[...prev.items,...data.items]}:data);
  },[url]);
  useEffect(()=>{
    const c=new AbortController();
    const handle=e=>{if (!c.signal.aborted) setError(e.response?.data?.message || 'Unable to load clearances.');};
    load(undefined,c.signal).catch(handle);
    if(staff) axios.get(apiBase+'/api/workplace/directory',{signal:c.signal}).then(r=>setPeople(r.data)).catch(handle);
    return ()=>c.abort();
  },[load,staff]);
  async function save(operation,success,after) {
    setError('');setNotice('');setBusy(true);
    try {await operation();after?.();await load();setNotice(success);}
    catch(e){setError(e.response?.data?.message || 'Unable to update clearance.');}
    finally{setBusy(false);}
  }
  return <section className="work-page"><header className="work-head"><h1>Exit clearance</h1></header>
    {error && <p className="alert alert-danger" role="alert">{error}</p>}{notice && <p className="alert alert-success" role="status">{notice}</p>}
    {staff && <form className="work-panel work-form" onSubmit={e=>{
      e.preventDefault();const form=e.currentTarget;
      save(()=>axios.post(url,Object.fromEntries(new FormData(form))),'Clearance opened.',()=>form.reset());
    }}><h2>Start clearance</h2><label className="work-field"><span>Employee</span><select name="employeeId" required defaultValue="">
      <option value="">Choose an employee</option>{people.filter(p=>p.userId && p.userId._id!==user._id && p.userId.role!=='Admin' && !p.userId.disabled && (user.role==='Admin'||p.userId.role!=='HR')).map(p=><option key={p._id} value={p._id}>{p.name} · {p.email}</option>)}</select></label>
      <label className="work-field"><span>Last working day</span><input type="date" name="lastDay" required/></label><button disabled={busy}>Open clearance</button></form>}
    <div className="work-panel"><h2>Clearance records</h2>{!page && !error && <p>Loading…</p>}{page?.items.length===0 && <p>No clearance records.</p>}
      {page?.items.map(row=><article key={row._id} className="work-item"><div className="work-line"><h3>{row.employeeId?.name}</h3><span className="status-pill">{row.status}</span></div>
        <small>Last working day {new Date(row.lastDay).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'})} · {row.steps.filter(s=>s.at).length} of {row.steps.length} cleared</small>
        <details className="case-history"><summary>Clearance checklist</summary>
          {row.steps.map(s=><div key={s.name} className="work-item"><strong>{s.name}</strong><small>{s.at?'Cleared'+(s.by?.name?' by '+s.by.name:''):'Awaiting clearance'}</small>
            {s.note && <p>{s.note}</p>}{s.canClear && <form className="decision-form" onSubmit={e=>{
              e.preventDefault();const note=new FormData(e.currentTarget).get('note');
              save(()=>axios.put(url+'/'+row._id,{action:'clear',step:s.name,note}),'Step recorded.');
            }}><input name="note" aria-label={s.name+' note'} placeholder="Clearance note or reference" required maxLength={400}/><button disabled={busy}>Clear step</button></form>}</div>)}</details>
        {(row.canCancel||row.canFinish) && <div className="work-line">{row.canCancel && <button className="secondary-action" disabled={busy} onClick={()=>{
          if(window.confirm('Cancel clearance for '+row.employeeId.name+'?')) save(()=>axios.put(url+'/'+row._id,{action:'cancel'}),'Clearance cancelled.');
        }}>Cancel clearance</button>}{row.canFinish && <button disabled={busy} onClick={()=>{
          if(window.confirm('Complete the exit and disable '+row.employeeId.name+'’s login?')) save(()=>axios.put(url+'/'+row._id,{action:'complete'}),'Exit completed and login disabled.');
        }}>Complete exit and disable login</button>}</div>}
      </article>)}
      {page?.next && <button disabled={busy} onClick={async()=>{setBusy(true);try{await load(page.next);}catch{setError('Unable to load older records.');}finally{setBusy(false);}}}>Load older records</button>}
    </div></section>;
}
