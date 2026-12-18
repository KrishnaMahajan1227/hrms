import { useContext, useState, useEffect } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { Modal, Dropdown } from "react-bootstrap";
import {
  Search,
  Bell,
  PanelLeftClose, PanelLeftOpen, Menu,
  LogOut,
  KeyRound,
  ChevronDown,
} from "lucide-react";
import { AuthContext } from "../context/authContext";
import { workspaceMenu, selectedDestination } from "./workspaceMenu.mjs";
import axios from 'axios';
import {apiBase} from '../api';
import useQuietRefresh from './useQuietRefresh';
import NavIcon from "./NavIcon";

export default function TopBar({mobile,drawer,compact,onToggle}) {
  const { user, logout } = useContext(AuthContext);
  const [open, toggle] = useState(false),
    [query, search] = useState("");
  const navigate = useNavigate(),
    loc = useLocation();
  const [count,setCount]=useState(0);
  const canLoad=!user.mustChangePassword;
  useEffect(()=>{
    if(!canLoad)return;
    const c=new AbortController();
    let timer, sequence = 0;
    const load=()=>{
      const id=++sequence;
      axios.get(apiBase+'/api/workplace/notifications',{signal:c.signal})
        .then(r=>{if(id===sequence && !c.signal.aborted)setCount(r.data.length)}).catch(()=>{});
    };
    const schedule=()=>{clearTimeout(timer);timer=setTimeout(load,120)};
    // Let the current screen start its own request first. No route-change poll.
    schedule();
    window.addEventListener('inbox-update',schedule);
    return ()=>{clearTimeout(timer);c.abort();window.removeEventListener('inbox-update',schedule)};
  },[canLoad,user._id]);
  useQuietRefresh(()=>window.dispatchEvent(new Event('inbox-update')),canLoad);
  const home = { label: "Dashboard", path: "/dashboard", to: "/dashboard" };
  const groups = workspaceMenu(user);
  const menu = user.role==='Employee'?groups:[{ title: "Workspace", links: [home] }, ...groups];
  const active = (l) => selectedDestination(l, loc, user.role);
  const group=menu.find(g=>g.links.some(active));
  const page=group?.links.find(active);
  const filtered = menu
    .map((g) => ({
      ...g,
      links: g.links.filter((l) =>
        (l.label + " " + l.path + " " + g.title)
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      ),
    }))
    .filter((g) => g.links.length);
  function start() {
    search("");
    toggle(true);
  }
  useEffect(() => {
    function key(e) {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "k" &&
        !document.querySelector('[role="dialog"],dialog[open]')
      ) {
        e.preventDefault();
        start();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  function go(to) {
    toggle(false);
    navigate(to);
  }
  return (
    <header className="orbit-header">
      <div>
        <button className="side-switch" aria-label={mobile?'Open navigation':compact?'Expand sidebar':'Collapse sidebar'} aria-expanded={mobile?drawer:!compact} onClick={onToggle}>{mobile?<Menu size={21}/>:compact?<PanelLeftOpen size={19}/>:<PanelLeftClose size={19}/>}</button>
        <div className="page-trail"><span>{group?.title || 'Workspace'}</span><strong>{page?.label || 'Home'}</strong></div>
        <button className="lookup" onClick={start} aria-label="Find a page"><Search size={17}/><span>Find a page</span><kbd>Ctrl K</kbd></button>
        <Link to="/notifications" aria-label="Notifications">
          <Bell size={19} />{count>0&&<span className="inbox-count">{count>99?"99+":count}</span>}
        </Link>
        <Dropdown align="end">
          <Dropdown.Toggle
            variant="link"
            className="account-menu"
            aria-label="Account menu"
          >
            <b>
              {user.name
                .trim()
                .split(/\s+/)
                .slice(0, 2)
                .map((n) => n[0])
                .join("")}
            </b>
            <span>
              {user.name}
              <small>{user.duty || user.role}</small>
            </span>
            <ChevronDown size={15} />
          </Dropdown.Toggle>
          <Dropdown.Menu>
            <Dropdown.Header>
              {user.name} · {user.role}
            </Dropdown.Header>
            <Dropdown.Item as={Link} to="/password">
              <KeyRound size={16} /> Change password
            </Dropdown.Item>
            <Dropdown.Item onClick={logout}>
              <LogOut size={16} /> Sign out
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown>
      </div>
      <Modal
        size="lg"
        show={open}
        onHide={() => toggle(false)}
        aria-labelledby="finder"
        scrollable
        animation={false}
        className="finder"
      >
        <Modal.Header closeButton>
          <h2 className="h5 m-0" id="finder">
            Find a page
          </h2>
        </Modal.Header>
        <Modal.Body>
          <input
            type="search"
            className="form-control"
            autoFocus
            aria-label="Search pages"
            placeholder="Search pages or modules"
            value={query}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && filtered.length)
                go(filtered[0].links[0].to);
            }}
          />
          <div className="finder-grid">
            {filtered.map((g) => (
              <section key={g.title}>
                <h3>{g.title}</h3>
                {g.links.map((l) => (
                  <button
                    key={l.to}
                    aria-current={active(l) ? "page" : undefined}
                    className="suite-link"
                    onClick={() => go(l.to)}
                  >
                    <NavIcon path={l.path} />
                    {l.label}
                  </button>
                ))}
              </section>
            ))}
          </div>
          {!filtered.length && <p role="status">No matching pages.</p>}
        </Modal.Body>
      </Modal>
    </header>
  );
}
