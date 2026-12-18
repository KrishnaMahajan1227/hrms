import { apiBase, apiStartupMessage } from '../api';
import { resetReads } from '../requests';
import { preloadCode, preloadScreen } from '../routes/preload';
import { useLocation } from 'react-router-dom';
import { useState, useEffect, useMemo, useRef } from 'react';
import axios from 'axios';

import { AuthContext } from './sessionContext.js';

function authFailure(error) {
  const status = error.response?.status;
  if (status >= 500 || status === 404 || error.code === 'ECONNABORTED' || error.badResponse) {
    const message = apiStartupMessage(error.code === 'ECONNABORTED' ? 504 : status, error.response?.data);
    return Object.assign(new Error(message || 'The HR API did not return a valid session.'), {configuration:true});
  }
  return error;
}
function sessionUser(res) {
  const u = res.data?.user;
  if (!u?._id || !u.role || !u.tenantId) throw authFailure({badResponse:true,response:res});
  return {
    _id:u._id, email:u.email || '', name:u.name || '', role:u.role, duty:u.duty || '',
    mustChangePassword:!!u.mustChangePassword, tenantId:u.tenantId,
    employeeId:u.employeeId || null, modules:Array.isArray(u.modules) ? u.modules : []
  };
}
function warmHome(user, destination) {
  if (user.role === 'Superadmin') return preloadCode('/platform');
  if (user.mustChangePassword) return preloadCode('/password');
  const home = user.role === 'Employee' ? '/attendance' : '/dashboard';
  preloadScreen(typeof destination !== 'string' || !destination || ['/', '/login', '/welcome'].includes(destination) ? home : destination, user);
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);       // { _id, email, name, role, tenantId, employeeId, modules[] }
  const [loading, setLoading] = useState(true); // true until /api/auth/me resolves or we know there's no token
  const [connectionError, setConnectionError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const location = useLocation();
  const initialPath = useRef(location.pathname + location.search);
  const endingSession = useRef(false);


  // Helper to attach bearer token per request
  const authHeaders = useMemo(
    () => () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } }),
    []
  );

  // Optional: also set axios default header so any ad-hoc calls still have token
  useEffect(() => {
    const t = localStorage.getItem('token');
    if (t) axios.defaults.headers.common.Authorization = `Bearer ${t}`;
    return () => { delete axios.defaults.headers.common.Authorization; };
  }, []);

  useEffect(() => {
    const id = axios.interceptors.response.use(undefined, error => {
      const token = localStorage.getItem('token');
      if (!endingSession.current && token && error.response?.data?.code === 'SESSION_INVALID' && error.config?.headers?.Authorization === 'Bearer ' + token) {
        endingSession.current = true;
        resetReads();
        localStorage.removeItem('token');
        delete axios.defaults.headers.common.Authorization;
        window.location.replace('/login');
      }
      return Promise.reject(error);
    });
    return () => axios.interceptors.response.eject(id);
  }, []);

  // Session hydration on first load
  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      setLoading(false); // no token; let ProtectedRoute redirect
      return;
    }

    const controller = new AbortController();
    preloadCode(initialPath.current.split('?')[0]);
    axios.get(apiBase + '/api/auth/me', { ...authHeaders(), signal:controller.signal, timeout:60000 })
      .then((res) => {
        if (controller.signal.aborted || token !== localStorage.getItem('token')) return;
        const u = sessionUser(res);
        warmHome(u,initialPath.current);
        setUser(u);
      })
      .catch(error => {
        if (controller.signal.aborted || token !== localStorage.getItem('token')) return;
        error = authFailure(error);
        if (error.response?.status === 401) {
          resetReads();
          localStorage.removeItem('token');
          delete axios.defaults.headers.common.Authorization;
          setUser(null);
        } else setConnectionError(error.configuration?error.message:'Reconnect to your workspace to continue.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [authHeaders, attempt]);

  const login = async (email, password) => {
    const res = await axios.post(apiBase + '/api/auth/login', {email,password}, {timeout:60000})
      .catch(error => { throw authFailure(error); });
    const nextUser = sessionUser(res);
    const {token} = res.data;
    if (!token) throw new Error('Login failed');
    resetReads();
    localStorage.setItem('token', token);
    axios.defaults.headers.common.Authorization = 'Bearer ' + token;
    warmHome(nextUser,location.state?.returnTo);
    setUser(nextUser);
  };

  const logout = async () => {
    if (endingSession.current) return;
    endingSession.current = true;
    resetReads();
    try {
      await axios.post(`${apiBase}/api/auth/logout`, {}, { ...authHeaders(), timeout:5000 });
    } catch { /* Always clear this browser's session, including when offline. */ }
    localStorage.removeItem('token');
    delete axios.defaults.headers.common.Authorization;
    window.location.replace('/login');
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, linkProfile:employeeId=>setUser(current=>current && {...current,employeeId}) }}>
      {connectionError ? <main className="work-page"><section className="work-panel"><h1>Connection interrupted</h1>
        <p>{connectionError}</p><button onClick={() => {
          setConnectionError(false); setLoading(true); setAttempt(n => n+1);
        }}>Retry connection</button></section></main> : children}
    </AuthContext.Provider>
  );
};
