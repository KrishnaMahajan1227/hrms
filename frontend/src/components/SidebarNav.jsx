import { useEffect, useMemo, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import "../styles/app-shell.css";

import { workspaceMenu } from './workspaceMenu.mjs';

export default function SidebarNav({ user, onNavigate }) {
  const loc = useLocation();
  const sections = useMemo(() => workspaceMenu(user), [user]);
  const [openKeys, setOpenKeys] = useState(() => new Set());

  // initialize: open the section that contains current route + the first section
  useEffect(() => {
    if (!sections.length) return;
    const next = new Set();

    // open the section that owns the current path
    const currentOwner = sections.find((s) => s.links.some(l => loc.pathname === l.path));
    if (currentOwner) next.add(currentOwner.title);

    // ensure at least the first section is open
    next.add(sections[0].title);

    setOpenKeys(next);
  }, [sections, loc.pathname]);

  const toggle = (key) => {
    setOpenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  return (
    <aside className="app-shell__sidebar" id="app-sidebar">
      <div className="app-shell__brand">
        <span aria-hidden="true" className="app-shell__logo-dot" />
        <div className="app-shell__brand-text">
          <div className="title">HR Suite</div>
          <div className="sub">People operations</div>
        </div>
      </div>

      <nav className="app-shell__nav" aria-label="Workspace navigation">
        <NavLink end to="/dashboard" onClick={onNavigate} className={({isActive}) => 'nav-link-item nav-home' + (isActive ? ' is-active' : '')}>Dashboard</NavLink>
        {user && sections.map((sec) => {
          const isOpen = openKeys.has(sec.title);
          return (
            <div key={sec.title} className={`nav-section ${isOpen ? "open" : ""}`}>
              <button
                type="button"
                className={`nav-section__head ${isOpen ? "is-open" : ""}`}
                aria-expanded={isOpen}
                onClick={() => toggle(sec.title)}
              >
                <span className="nav-section__title">{sec.title}</span>
                <span className="nav-section__chev" aria-hidden>▾</span>
              </button>

              <div className="nav-section__body" hidden={!isOpen}>
                <ul className="nav-section__list">
                  {sec.links.map((lnk) => (
                    <li key={`${sec.title}-${lnk.to}`}>
                      <NavLink
                        to={lnk.to}
                        className={({ isActive }) => "nav-link-item" + (isActive ? " is-active" : "")}
                        onClick={onNavigate}
                        end
                      >
                        
                        <span className="nav-link-item__label">{lnk.label}</span>
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          );
        })}
      </nav>

      <div className="app-shell__sidebar-footer">
        <div className="muted">Signed in as</div>
        <div className="userline">
          {(user?.name || "—")} <span className="role">• {(user?.duty || user?.role || "Guest")}</span>
        </div>
      </div>
    </aside>
  );
}
