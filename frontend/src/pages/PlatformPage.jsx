import {useCallback,useContext,useEffect,useState} from 'react';
import axios from 'axios';
import {AuthContext} from '../context/authContext';
import {apiBase} from '../api';
import NewPassword from '../components/NewPassword';
import '../styles/access.css';
import { PlatformActivity, ReportButtons } from '../components/PlatformExtras';

const url=apiBase+'/api/platform/companies';
const actions={Pending:['approve','reject','delete'],Active:['suspend'],Suspended:['restore','archive'],Archived:['reopen'],Rejected:['delete']};
const names={approve:'Approve',reject:'Reject',suspend:'Suspend access',restore:'Restore access',archive:'Archive',reopen:'Reopen as suspended',delete:'Delete registration','reset-owner':'Reset owner password'};
const countLabels={total:'Total users',activated:'Activated',awaiting:'Awaiting setup',disabled:'Disabled'};

const validCount=value=>Number.isSafeInteger(value) && value>=0;

function companyCounts(row){
  const counts={};
  for(const key of Object.keys(countLabels)){
    const value=row.userCounts?.[key];
    counts[key]=validCount(value)?value:null;
  }
  // Older APIs count enabled accounts, including those awaiting activation.
  counts.enabled=validCount(row.accounts)?row.accounts:
    counts.total!==null && counts.disabled!==null && counts.disabled<=counts.total?counts.total-counts.disabled:null;
  return counts;
}

function sumCounts(rows){
  const totals={};
  for(const key of [...Object.keys(countLabels),'enabled']){
    totals[key]=rows.every(r=>r.userCounts[key]!==null)
      ?rows.reduce((sum,r)=>sum+r.userCounts[key],0):null;
  }
  return totals;
}

function Counts({counts,summary=false}){
  const labels=counts && counts.total===null && counts.enabled!==null
    ?{...countLabels,enabled:'Enabled accounts'}:countLabels;
  return <dl aria-label={summary?'All company users':'Company users'} className={summary?'platform-totals':'company-counts'}>
    {Object.entries(labels).map(([key,label])=><div key={key}><dt>{label}</dt><dd>{counts ? counts[key] ?? 'Unavailable' : '…'}</dd></div>)}
  </dl>;
}

function CompanyForm({row,onSave,busy}){
  const editContact=!row || ['Pending','Rejected'].includes(row.status);
  return <form onSubmit={e=>{e.preventDefault();onSave(Object.fromEntries(new FormData(e.currentTarget)));}}>
    <label>Company name<input name="company" defaultValue={row?.name} maxLength={140} required/></label>
    {editContact && <><label>Contact name<input name="name" defaultValue={row?.contactName} maxLength={120} required/></label>
      <label>Contact email<input name="email" defaultValue={row?.contactEmail} type="email" maxLength={254} required/></label></>}
    <button disabled={busy}>{row?'Save changes':'Create registration'}</button>
  </form>;
}

function OwnerPassword({row,busy,onSave}){
  const approval=row.status==='Pending';
  return <details><summary>{approval?'Approve with an initial password':'Reset owner password'}</summary>
    <form onSubmit={async event=>{
      event.preventDefault();const form=event.currentTarget;
      if(await onSave(new FormData(form).get('password'))) form.reset();
    }}>
      <p>Set an initial password and share it privately with the verified owner. They will change it at first sign-in.</p>
      <NewPassword/><button disabled={busy}>{approval?'Approve':'Save owner password'}</button>
    </form></details>;
}

export default function PlatformPage(){
  const {user,logout}=useContext(AuthContext);
  const [rows,setRows]=useState(null),[filter,setFilter]=useState('All'),[search,setSearch]=useState('');
  const [tab,setTab]=useState('Overview');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(null),[creating,setCreating]=useState(false);
  const load=useCallback(async()=>{
    const {data}=await axios.get(url);
    if(!Array.isArray(data) || data.some(r=>!r || typeof r._id!=='string' || typeof r.name!=='string' || !Object.hasOwn(actions,r.status)))
      throw new Error('Invalid company directory response');
    setRows(data.map(r=>({...r,userCounts:companyCounts(r)})));
  },[]);
  useEffect(()=>{if(!user.mustChangePassword) load().catch(()=>setError('Unable to load companies. Select Refresh to retry.'));},[load,user.mustChangePassword]);

  async function mutate(row,action,fields={}){
    if(names[action]){
      const warning=action==='reset-owner'?' This signs the owner out and sets the initial password you entered.':'';
      if(!window.confirm(names[action]+' for '+row.name+'?'+(action==='approve'?' Confirm the named contact requested this workspace.':'')+warning)) return;
    }
    setBusy(true);setError('');setNotice(null);
    try{
      if(!row) await axios.post(url,fields);
      else if(action==='delete') await axios.delete(url+'/'+row._id);
      else await axios.patch(url+'/'+row._id,{action,...fields});
      setNotice(!row?'Company registration created. Review the contact before approval.':
        action==='delete'?'Registration deleted.': action==='approve'?'Company approved. The owner can now sign in.':
        action==='reset-owner'?'Owner password reset. Share the initial password privately with the verified owner.':'Company updated.');
      if(!row){setCreating(false);setSearch('');setFilter('Pending');}
      try{await load();}catch{setError('The change was saved. Select Refresh to update the counts.');}
      return true;
    }catch(e){setError(e.response?.data?.message || 'Unable to save this change.');}finally{setBusy(false);}
  }

  async function changePassword(event){
    event.preventDefault();setError('');setBusy(true);
    const {currentPassword,password,confirm}=Object.fromEntries(new FormData(event.currentTarget));
    if(password!==confirm){setError('The new passwords do not match.');setBusy(false);return;}
    try{await axios.post(apiBase+'/api/auth/password',{currentPassword,password});
      localStorage.removeItem('token');delete axios.defaults.headers.common.Authorization;sessionStorage.setItem('password-updated','1');window.location.replace('/login');}
    catch(e){setError(e.response?.data?.message || 'Unable to change password.');}finally{setBusy(false);}
  }

  const query=search.trim().toLowerCase();
  const visible=(rows || []).filter(r=>(filter==='All'||r.status===filter) &&
    [r.name,r.contactEmail,r.contactName].some(v=>typeof v==='string' && v.toLowerCase().includes(query)));
  const totals=rows && sumCounts(rows);
  return <main className="platform"><header><div><small>HR Suite · Superadmin</small><h1>Company administration</h1></div><button onClick={logout}>Sign out</button></header>
    {error && <p role="alert">{error}</p>}
    {!user.mustChangePassword && <>
      <nav className="platform-tabs" aria-label="Superadmin sections">{['Overview','Companies','Activity','Account'].map(t=>
        <button key={t} aria-current={tab===t?'page':undefined} onClick={()=>setTab(t)}>{t}</button>)}</nav>
      {tab!=='Activity' && tab!=='Account' && <section className="platform-counts" aria-label="Company status filters">{['All','Pending','Active','Suspended'].map(s=>
        <button key={s} aria-pressed={filter===s} onClick={()=>{setFilter(s);setTab('Companies');}}><strong>{rows?(s==='All'?rows.length:rows.filter(r=>r.status===s).length):'…'}</strong>{s==='All'?'Companies':s}</button>)}</section>}
      {tab==='Overview' && <>
        <Counts counts={totals} summary/>
        <section className="platform-panel"><header><h2>Waiting for your approval</h2></header>
          {!rows?<p>Loading…</p>:!rows.some(r=>r.status==='Pending')?<p>No pending registrations.</p>:<ul>{rows.filter(r=>r.status==='Pending').map(r=>
            <li key={r._id}><strong>{r.name}</strong> · {r.contactEmail} <button onClick={()=>{setFilter('Pending');setSearch(r.name);setTab('Companies');}}>Review</button></li>)}</ul>}
        </section>
        <section className="platform-panel"><header><h2>Newest companies</h2></header>
          {rows?.length?<ul>{rows.slice(0,5).map(r=><li key={r._id}><strong>{r.name}</strong> · {r.status} · {r.employees} employees</li>)}</ul>:<p>{rows?'No companies yet.':'Loading…'}</p>}
        </section></>}
      {tab==='Activity' && <PlatformActivity/>}
      {notice && <section role="status" className="platform-message"><p>{notice}</p> <button onClick={()=>setNotice(null)}>Dismiss</button></section>}
      {tab==='Companies' && <section className="platform-panel"><header><h2>Company directory</h2><ReportButtons kind="companies" onError={setError}/>
        <button onClick={()=>setCreating(v=>!v)} aria-expanded={creating}>{creating?'Cancel creation':'Add company'}</button></header>
        {creating && <CompanyForm onSave={data=>mutate(null,'create',data)} busy={busy}/>}
        <div className="platform-controls"><label>Search companies<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
          <label>Status<select aria-label="Company status filter" value={filter} onChange={e=>setFilter(e.target.value)}>{['All',...Object.keys(actions)].map(s=><option key={s}>{s}</option>)}</select></label>
          <button disabled={busy} onClick={()=>{setError('');load().catch(()=>setError('Unable to refresh.'));}}>Refresh</button></div>
        {!rows?<p>{error?'Company directory unavailable.':'Loading companies…'}</p>:!visible.length?<p>No companies match this view.</p>:visible.map(r=><article key={r._id}>
          <header><div><h3>{r.name}</h3><p>{[r.contactName,r.contactEmail].filter(Boolean).join(' · ') || 'Legacy workspace'}</p></div><b>{r.status}</b></header>
          <Counts counts={r.userCounts}/>
          <p>Registered {r.createdAt?new Date(r.createdAt).toLocaleDateString('en-GB'):'—'} · Employees {r.employees ?? 0} · Admins {r.roles?.Admin ?? 0} · HR {r.roles?.HR ?? 0} · Managers {r.roles?.Manager ?? 0}</p>
          <div className="platform-actions">{actions[r.status].filter(a=>a!=='approve'||!r.needsOwnerPassword).map(a=>
            <button key={a} type="button" className={a==='delete'?'danger-action':undefined} disabled={busy} onClick={()=>mutate(r,a)}>{names[a]}</button>)}</div>
          {((r.status==='Pending' && r.needsOwnerPassword)||(r.status==='Active' && r.hasOwner)) &&
            <OwnerPassword key={r.status} row={r} busy={busy} onSave={password=>mutate(r,r.status==='Pending'?'approve':'reset-owner',{password})}/>}
          <details><summary>Edit company</summary><CompanyForm key={[r.name,r.contactName,r.contactEmail,r.status].join('|')} row={r} busy={busy} onSave={fields=>mutate(r,'edit',fields)}/></details>
        </article>)}
      </section>}</>}
    {(user.mustChangePassword || tab==='Account') && <details className="platform-panel" open><summary>{user.mustChangePassword?'Set your private Superadmin password to continue':'Change Superadmin password'}</summary>
      <form onSubmit={changePassword}><label>Current password<input type="password" name="currentPassword" autoComplete="current-password" required/></label>
      <NewPassword/><label>Confirm new password<input type="password" name="confirm" autoComplete="new-password" required/></label><button disabled={busy}>Change password and sign out</button></form></details>}
  </main>;
}
