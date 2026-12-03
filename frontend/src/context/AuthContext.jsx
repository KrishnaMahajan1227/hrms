import { apiBase } from '../api';
// frontend/src/context/AuthContext.jsx
import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';

import { AuthContext } from './authContext';

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);       // { _id, email, name, role, tenantId, employeeId, modules[] }
  const [loading, setLoading] = useState(true); // true until /api/auth/me resolves or we know there's no token
  const [connectionError, setConnectionError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const navigate = useNavigate();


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
      if (token && error.response?.data?.code === 'SESSION_INVALID' && error.config?.headers?.Authorization === 'Bearer ' + token) {
        localStorage.removeItem('token');
        delete axios.defaults.headers.common.Authorization;
        setUser(null);
        navigate('/login', { replace:true });
      }
      return Promise.reject(error);
    });
    return () => axios.interceptors.response.eject(id);
  }, [navigate]);

  // Session hydration on first load
  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      setLoading(false); // no token; let ProtectedRoute redirect
      return;
    }

    const controller = new AbortController();
    axios
      .get(`${apiBase}/api/auth/me`, { ...authHeaders(), signal:controller.signal, timeout:15000 })
      .then((res) => {
        if (controller.signal.aborted || token !== localStorage.getItem('token')) return;
        const u = res.data?.user || {};
        setUser({
          _id: u._id || null,
          email: u.email || '',
          name: u.name || '',
          role: u.role || '', duty: u.duty || '',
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
        } else setConnectionError(true);
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [authHeaders, attempt]);

  const login = async (email, password) => {
    const res = await axios.post(`${apiBase}/api/auth/login`, { email, password });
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
      role: u?.role || '', duty: u?.duty || '',
      tenantId: u?.tenantId || '',
      employeeId: u?.employeeId || null,                    // ✅ critical
      modules: Array.isArray(u?.modules) ? u.modules : [],  // ✅ critical
    };
    setUser(nextUser);

    navigate('/', { replace: true });
  };

  const logout = async () => {
    try {
      await axios.post(`${apiBase}/api/auth/logout`, {}, authHeaders());
    } catch { /* Always clear this browser's session, including when offline. */ }
    localStorage.removeItem('token');
    delete axios.defaults.headers.common.Authorization;
    setUser(null);
    navigate('/login', { replace: true });
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>
      {connectionError ? <main className="work-page"><section className="work-panel"><h1>Connection interrupted</h1>
        <p>Reconnect to your workspace to continue.</p><button onClick={() => {
          setConnectionError(false); setLoading(true); setAttempt(n => n+1);
        }}>Retry connection</button></section></main> : children}
    </AuthContext.Provider>
  );
};
