import Identity from "../components/Identity";
import {useState} from 'react';
import {Link} from 'react-router-dom';
import axios from 'axios';
import {apiBase} from '../api';
import NewPassword from '../components/NewPassword';
import '../styles/access.css';

export default function RegisterPage(){
  const [message,setMessage]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function submit(event){
    event.preventDefault();
    const values=Object.fromEntries(new FormData(event.currentTarget));
    setError('');setBusy(true);
    try{
      const {data}=await axios.post(apiBase+'/api/platform/registration',values);
      setMessage(data.message);
    }catch(e){setError(e.response?.data?.message || 'Unable to reach the HR server. Please try again.');}
    finally{setBusy(false);}
  }
  return <main className="access-page"><section className="access-card">
    <Identity/><h1>Register your company</h1>
    {message?<p role="status">{message}</p>:<>
      <p>Choose the password you’ll use to sign in after your company is approved.</p>
      <form onSubmit={submit}>
        <label>Company name<input name="company" maxLength={140} required/></label>
        <label>Contact name<input name="name" maxLength={120} required/></label>
        <label>Work email<input name="email" type="email" autoComplete="username" maxLength={254} required/></label>
        <NewPassword/>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy}>{busy?'Submitting…':'Register company'}</button>
      </form></>}
    <nav><Link to="/login">Sign in</Link></nav>
  </section></main>;
}
