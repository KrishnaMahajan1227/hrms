import { apiBase,checkApi } from '../api';
import { useState, useEffect, useMemo, useRef } from 'react';
import axios from 'axios';

import { AuthContext } from './sessionContext.js';

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);       // { _id, email, name, role, tenantId, employeeId, modules[] }
  const [loading, setLoading] = useState(true); // true until /api/auth/me resolves or we know there's no token
  const [connectionError, setConnectionError] = useState(false);
  const [attempt, setAttempt] = useState(0);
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
    checkApi(controller.signal).then(()=>axios.get(`${apiBase}/api/auth/me`, { ...authHeaders(), signal:controller.signal, timeout:60000 }))
      .then((res) => {
        if (controller.signal.aborted || token !== localStorage.getItem('token')) return;
        const u = res.data?.user || {};
        setUser({
          _id: u._id || null,
          email: u.email || '',
          name: u.name || '',
          role: u.role || '', mustChangePassword:!!u.mustChangePassword, duty: u.duty || '',
          tenantId: u.tenantId || '',
          employeeId: u.employeeId || null,                 // ✅ critical for Employee flows
          modules: Array.isArray(u.modules) ? u.modules : [],// ✅ never undefined
        });
      })
      .catch(error => {
        if (controller.signal.aborted || token !== localStorage.getItem('token')) return;
        if (error.response?.status === 401) {
          localStorage.removeItem('token');
          delete axios.defaults.headers.common.Authorization;
          setUser(null);
        } else setConnectionError(error.configuration?error.message:'Reconnect to your workspace to continue.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [authHeaders, attempt]);

  const login = async (email, password) => {
    await checkApi();
    const res = await axios.post(`${apiBase}/api/auth/login`, { email, password }, { timeout:60000 });
    const { token, user: u } = res.data || {};
    if (!token) throw new Error('Login failed');

    // persist token
    localStorage.setItem('token', token);
    axios.defaults.headers.common.Authorization = `Bearer ${token}`;

    // persist user
    const nextUser = {
      _id: u?._id || null,
      email: u?.email || '',
      name: u?.name || '',
      role: u?.role || '', mustChangePassword:!!u?.mustChangePassword, duty: u?.duty || '',
      tenantId: u?.tenantId || '',
      employeeId: u?.employeeId || null,                    // ✅ critical
      modules: Array.isArray(u?.modules) ? u.modules : [],  // ✅ critical
    };
    setUser(nextUser);

    // The sign-in route selects the destination from the authenticated role.
  };

  const logout = async () => {
    if (endingSession.current) return;
    endingSession.current = true;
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
