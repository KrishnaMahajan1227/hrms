import { useContext } from "react";
import { AuthContext } from "../context/authContext";
import { useNavigate, Link } from "react-router-dom";
import "../styles/app-shell.css";

export default function TopBar({ navOpen, onToggleNav }) {
  const { user, logout } = useContext(AuthContext) || {};
  const navigate = useNavigate();

  return (
    <header className="app-shell__topbar">
      <div className="topbar__left">
        <button type="button" className="btn-ghost topbar__menu" aria-controls="app-sidebar"
          aria-expanded={navOpen} onClick={onToggleNav}>
          Menu
        </button>
        <button
          className="brand-btn"
          onClick={() => navigate("/dashboard")}
          aria-label="Go to Dashboard"
        >
          Workspace home
        </button>
      </div>

      <div className="topbar__right">
        {user ? (
          <>
            <span className="user-pill">
              <span className="user-name">{user.name || "User"}</span>
              <span className="user-role">{user.duty || user.role || "Role"}</span>
            </span>
            <button className="btn-ghost" onClick={logout}>Logout</button>
          </>
        ) : (
          <Link to="/login" className="btn-ghost">Login</Link>
        )}
      </div>
    </header>
  );
}
