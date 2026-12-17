import Identity from "../components/Identity";
import {Eye, EyeOff, ArrowRight} from "lucide-react";
import { useState, useContext, useEffect } from 'react';
import { Link,useLocation } from 'react-router-dom';
import '../styles/access.css';
import { AuthContext } from '../context/authContext';

const LoginPage = () => {
  const [changed]=useState(()=>sessionStorage.getItem('password-updated'));
  useEffect(()=>{sessionStorage.removeItem('password-updated')},[]);
  const {state}=useLocation();
  const { login } = useContext(AuthContext);
  const [formData, setFormData] = useState({ email: state?.email || '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(formData.email, formData.password);
    } catch (err) {
      setError(err.configuration?err.message:err.response?.data?.message || err.response?.data?.errors?.[0]?.msg || (err.response ? 'Unable to sign in. Please try again.' : 'Cannot reach the HR server. Check the connection and try again.'));
    } finally {
      setLoading(false);
    }
  };

  const [visible,show]=useState(false);
  return <main className="sign-page"><div className="sign-card">
    <Identity/><h1>Welcome back</h1><p>Sign in with your work email.</p>
    {changed&&<div role="status" className="alert alert-success">Password updated. Use your new password to sign in.</div>}
    {error&&<div className="alert alert-danger" role="alert">{error}</div>}
    <form onSubmit={handleSubmit}>
    <label htmlFor="email">Work email</label>
    <input id="email" type="email" required autoComplete="username" placeholder="name@company.com" name="email" disabled={loading} value={formData.email} onChange={handleChange}/>
    <label htmlFor="password">Password</label>
    <div><input id="password" required name="password" type={visible?'text':'password'} autoComplete="current-password" value={formData.password} onChange={handleChange} disabled={loading}/>
    <button type="button" aria-label={visible?'Hide password':'Show password'} onClick={()=>show(!visible)}>{visible?<EyeOff size={19}/>:<Eye size={19}/>}</button></div>
    <button type="submit" disabled={loading}>{loading?'Signing in…':'Sign in'} <ArrowRight size={18}/></button>
    </form>
    <p>Lost access? Contact your administrator.</p>
    <Link to="/">Back to home</Link> · <Link to="/register-company">Register a company</Link>
    </div></main>;
};
export default LoginPage;
