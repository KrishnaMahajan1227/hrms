import { useContext, useEffect, useState } from "react";
import { Outlet } from "react-router-dom";
import { AuthContext } from "../context/authContext";
import SidebarNav from "./SidebarNav";
import TopBar from "./TopBar";
import "../styles/app-shell.css";
import "../styles/workplace.css";

export default function AppShell() {
  const { user } = useContext(AuthContext) || {};
  const [navOpen, setNavOpen] = useState(false);
  useEffect(()=>{
    if(!navOpen) return;
    function dismiss(event){
      if(event.key==='Escape'){setNavOpen(false);document.querySelector('.topbar__menu')?.focus();}
    }
    window.addEventListener('keydown',dismiss);
    return ()=>window.removeEventListener('keydown',dismiss);
  },[navOpen]);
  return (
    <div className={`app-shell${navOpen ? " app-shell--nav-open" : ""}`}>
      <TopBar navOpen={navOpen} onToggleNav={() => setNavOpen(open => !open)} />
      {navOpen && <button type="button" className="nav-dismiss" aria-label="Close navigation" onClick={()=>setNavOpen(false)}/>}
      <SidebarNav user={user} onNavigate={() => setNavOpen(false)} />
      <main className="app-shell__content">
        <Outlet />
      </main>
    </div>
  );
}
