import {useId,useState} from 'react';
import {passwordError,passwordHint} from '../../../shared/password.mjs';
import '../styles/access.css';

export default function NewPassword() {
  const id=useId();
  const [visible,setVisible]=useState(false);
  const [error,setError]=useState('');
  return <div className="password-field">
    <label htmlFor={id}>New password</label>
    <div className="password-entry"><input id={id} name="password" type={visible?'text':'password'} autoComplete="new-password"
      aria-describedby={id+'-help'} aria-invalid={error?true:undefined} required onChange={event=>{
        const message=passwordError(event.target.value);
        event.target.setCustomValidity(message);
        setError(event.target.value?message:'');
      }}/>
      <button type="button" aria-label={visible?'Hide new password':'Show new password'} aria-pressed={visible}
        onClick={()=>setVisible(v=>!v)}>{visible?'Hide':'Show'}</button></div>
    <span id={id+'-help'} className="password-help" aria-live="polite">{error || passwordHint}</span>
  </div>;
}
