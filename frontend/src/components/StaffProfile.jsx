import { useContext, useEffect, useState } from 'react';
import axios from 'axios';
import { AuthContext } from '../context/authContext';
import { apiBase } from '../api';

export default function StaffProfile() {
  const { user, linkProfile } = useContext(AuthContext);
  const [choices,setChoices] = useState([]);
  const [department,setDepartment] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [attempt,setAttempt] = useState(0);
  const [failed,setFailed] = useState(false);
  useEffect(()=>{
    const controller = new AbortController();
    setFailed(false); setError('');
    axios.get(apiBase+'/api/employees/me/setup-options',{signal:controller.signal})
      .then(({data})=>setChoices(data.departments))
      .catch(e=>{if(!controller.signal.aborted){setError(e.response?.data?.message||'Could not load departments.');setFailed(true);}});
    return ()=>controller.abort();
  },[attempt]);
  async function submit(event) {
    event.preventDefault();
    const details = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true); setError('');
    try {
      const {data} = await axios.post(apiBase+'/api/employees/me/profile',details);
      linkProfile(data.employeeId);
    } catch(e) { setError(e.response?.data?.message || 'Could not link your employee profile.'); }
    finally { setBusy(false); }
  }
  const titles = choices.find(item=>item.name===department)?.designations || [];
  return <section className="profile-setup"><h3>Set up your employee profile</h3>
    <p>Add your work details once to use attendance, leave and timesheets with your {user.role} login.</p>
    {error && <p role="alert">{error} {failed && <button onClick={()=>setAttempt(n=>n+1)}>Retry</button>}</p>}
    <form onSubmit={submit}>
      <label>Department<select name="department" required value={department} onChange={e=>setDepartment(e.target.value)}>
        <option value="">Select department</option>{choices.map(d=><option key={d.name}>{d.name}</option>)}</select></label>
      <label>Designation<select name="designation" required key={department} disabled={!department}>
        <option value="">Select designation</option>{titles.map(t=><option key={t}>{t}</option>)}</select></label>
      <label>Work location<input name="location" maxLength={120} required/></label>
      {department && !titles.length && <p>Add a designation for this department in Organization Structure, or ask HR to add one.</p>}
      <button className="btn btn-primary" disabled={busy || !titles.length}>Save profile</button>
    </form></section>;
}
