// frontend/src/components/ProtectedRoute.jsx
import { useContext } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { AuthContext } from '../context/authContext';

const ProtectedRoute = ({ children, roles, modules, duties = [] }) => {
  const location = useLocation();
  const { user, loading } = useContext(AuthContext);

  if (loading) return <div>Loading...</div>;

  // Not logged in
  if (!user) return <Navigate to="/login" state={{returnTo:location.pathname + location.search + location.hash}} replace />;

  if (user.role==='Superadmin' && !roles?.includes('Superadmin')) return <Navigate to="/platform" replace />;

  if (user.role!=='Superadmin' && user.mustChangePassword && location.pathname!=='/password') return <Navigate to='/password' replace />;

  // Role check
  if (roles && !roles.includes(user.role) && !duties.includes(user.duty)) {
    // Send to a sane default the user can access
    const fallback = '/dashboard';
    return <Navigate to={fallback} replace />;
  }

  // Module check (if provided)
  const userModules = Array.isArray(user.modules) ? user.modules : [];
  if (modules && !modules.every((m) => userModules.includes(m))) {
    const fallback = '/dashboard';
    return <Navigate to={fallback} replace />;
  }

  return children;
};

export default ProtectedRoute;
