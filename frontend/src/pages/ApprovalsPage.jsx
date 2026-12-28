import { duration } from '../components/time';
import '../styles/approvals.css';
import {
  Inbox,
  CalendarDays,
  Clock3,
  Timer,
  Search,
  ArrowUpRight,
  Check,
  RefreshCw,
  CheckCheck,
} from "lucide-react";
import { loadApprovals } from "../components/approvalQueue.mjs";
import { AuthContext } from "../context/authContext";
import { useCallback, createElement, useEffect, useState, useContext, useRef } from "react";
import axios from "axios";
import { apiBase } from "../api";
import { Link, useSearchParams } from "react-router-dom";
import ProtectedRoute from "../components/ProtectedRoute";
import useQuietRefresh from "../components/useQuietRefresh";
const api = apiBase + "/api";
const dt = (v) =>
  v
    ? new Date(v).toLocaleDateString("en-GB", {
        day: "numeric",
        timeZone: "Asia/Kolkata",
        month: "short",
        year: "numeric",
      })
    : "";
function Queue() {
  const [params, update] = useSearchParams();
  const kind = ["requests", "sheets", "leaves"].includes(params.get("kind"))
    ? params.get("kind")
    : "all";
  const [selected,select]=useState([]);
  const [progress,showProgress]=useState('');
  const setKind = (next) => {
    select([]);
    setReject("");
    search("");
    update({ kind: next }, { replace: true });
  };
  const [data, setData] = useState({ requests: [], sheets: [], leaves: [] }),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [reject, setReject] = useState(""),
    [reason, setReason] = useState(""),
    [loaded, setLoaded] = useState(false);
  const { user } = useContext(AuthContext);
  const active = useRef(null);
  const [loadError, setLoadError] = useState("");
  const load=useCallback(async (fresh=false) => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    try {
      const queue = await loadApprovals(
        async (path) => (await axios.get(api + path, { signal, fresh, params:path==="/workplace/approvals"?{weeks:1}:undefined })).data,
        user,
      );
      if (signal.aborted) return;
      const weeks=(queue.weeks||[]).map(w=>({...w,weekly:true,createdAt:w.updatedAt}));
      setData({...queue,sheets:[...weeks,...queue.sheets]});
      setLoaded(true);
      setLoadError("");
    } catch (e) {
      if (signal.aborted) return;
      setLoaded(false);
      setLoadError(
        e.response?.status === 404
          ? "Approval services are unavailable. Check the API address and restart the updated backend."
          : e.response?.data?.message || "Unable to refresh approvals.",
      );
    }
  },[user]);
  useEffect(() => {
    load();
    return () => active.current?.abort();
  }, [load]);
  useQuietRefresh(load, !busy && !reject && !selected.length);
  const signature=r=>r._id+'-'+(r.updatedAt||r.createdAt||'');
  function submitWeeks(weeks, approved, reason) {
    return axios.post(api+'/timesheets/bulk-'+(approved?'approve':'reject'),{
      ids:weeks.map(r=>r._id), revisions:Object.fromEntries(weeks.map(r=>[r._id,r.updatedAt])), reason
    });
  }
  function perform(group,row,approved,reason) {
    if(row.weekly) return submitWeeks([row],approved,reason);
    const path=group==='requests'?'/workplace/requests/':group==='sheets'?'/timesheets/requests/':'/leaves/';
    return axios.put(api+path+row._id,{
      status:approved?(group==='leaves'?'Manager_Approved':'Approved'):'Rejected',
      decisionNote:approved?'':reason, rejectReason:approved?'':reason
    });
  }
  async function decide(group, row, approved) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await perform(group,row,approved,reason);
      select([]);
      setReject("");
      setReason("");
      await load();
      setMessage("Decision recorded.");
    } catch (e) {
      setError(e.response?.data?.message || "Decision failed");
    } finally {
      setBusy(false);
    }
  }
  const [query, search] = useState(""),
    [order, sort] = useState("old");
  const groups = [
    ["requests", "Attendance", "/requests", Clock3],
    ["sheets", "Timesheets", "/timesheets", Timer],
    ["leaves", "Leave", "/leaves?view=team", CalendarDays],
  ];
  const all = groups.flatMap(([key, label, path]) =>
    data[key].map((r) => ({
      key,
      label,
      path,
      r,
      name: r.employeeId?.name || "Employee unavailable",
    })),
  );
  const visible = all
    .filter(
      ({ key, name, r, label }) =>
        (kind === "all" || kind === key) &&
        [name, label, r.kind, r.reason, r.leaveType]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) =>
      order === "name"
        ? a.name.localeCompare(b.name)
        : (order === "old" ? 1 : -1) *
          ((Date.parse(a.r.createdAt) || 0) - (Date.parse(b.r.createdAt) || 0)),
    );
  const chosen=visible.filter(({r})=>selected.includes(signature(r)));
  const batch=visible.slice(0,50);
  const allChecked=batch.length>0 && batch.every(({r})=>selected.includes(signature(r)));
  async function bulk() {
    if(!chosen.length || !window.confirm('Approve '+chosen.length+' selected request(s)? Each decision will be recorded.')) return;
    setBusy(true); setError(''); setMessage(''); setReject('');
    const weeks=chosen.filter(({r})=>r.weekly);
    const singles=chosen.filter(({r})=>!r.weekly);
    let count=0;
    const failures=[];
    try {
      showProgress('Approving '+chosen.length+'…');
      // Weekly timesheets are one transaction. Other types use their existing decision endpoints.
      if (weeks.length) {
        try { await submitWeeks(weeks.map(({r})=>r),true,''); count+=weeks.length; }
        catch(e) { failures.push('Weekly timesheets — '+(e.response?.data?.message||'Check the refreshed list.')); }
      }
      for (const [index,{key,r,name}] of singles.entries()) {
        try { await perform(key,r,true,''); count++; }
        catch(e) { failures.push(name+' — '+(e.response?.data?.message||'Check the refreshed list.')); }
        showProgress('Processed '+(weeks.length+index+1)+' of '+chosen.length);
      }
      select([]); await load(true);
      if(count) setMessage(count+' of '+chosen.length+' approved.');
      if(failures.length) setError((chosen.length-count)+' unconfirmed. '+failures.join(' · '));
    } finally {showProgress('');setBusy(false);}
  }
  const clock = (v) =>
    v
      ? new Date(v).toLocaleTimeString("en-IN", {
          hour: "numeric",
          minute: "2-digit",
        })
      : "—";
  return (
    <section className="review">
      <header className="vista">
        <small>{user.role} workspace</small>
        <h1>Approval centre</h1>
        <p>
          {!loaded
            ? "Review attendance, timesheets and leave."
            : all.length === 0
              ? "No requests are waiting for review."
              : all.length +
                " " +
                (all.length === 1 ? "request needs" : "requests need") +
                " your review."}
        </p>
      </header>
      <div className="review-panel">
        <nav aria-label="Approval filters">
          {[["all", "All requests", "", Inbox], ...groups].map(
            ([key, label, , Icon]) => (
              <button
                key={key}
                disabled={busy}
                aria-pressed={kind === key}
                onClick={() => setKind(key)}
              >
                {createElement(Icon,{size:17,'aria-hidden':true})}
                {label}
                <b>
                  {loaded
                    ? key === "all"
                      ? all.length
                      : data[key].length
                    : "–"}
                </b>
              </button>
            ),
          )}
        </nav>
        <div className="review-tools">
          <label>
            <Search size={17} />
            <input
              type="search"
              value={query}
              aria-label="Search requests"
              onChange={(e) => {
                select([]);search(e.target.value);
              }}
              placeholder="Search employee or request"
            />
          </label>
          <select
            aria-label="Sort requests"
            value={order}
            onChange={(e) => sort(e.target.value)}
          >
            <option value="old">Oldest first</option>
            <option value="new">Newest first</option>
            <option value="name">Employee A–Z</option>
          </select>
          <button
            aria-label="Refresh requests"
            title="Refresh requests"
            onClick={() => {select([]);load(true);}}
            disabled={busy}
          >
            <RefreshCw size={16} />
          </button>
        </div>
        {loaded&&visible.length>0&&<div className="review-bulk">
          <label><input type="checkbox" checked={allChecked} disabled={busy}
            onChange={()=>select(allChecked?[]:batch.map(({r})=>signature(r)))}/>
            {visible.length>50?'Select first 50':'Select all'}<small>{chosen.length} selected</small>
          </label>
          <button type="button" disabled={busy||!chosen.length} onClick={bulk}>
            <CheckCheck size={17}/> {progress||'Approve selected'+(chosen.length?' ('+chosen.length+')':'')}
          </button>
        </div>}
        {loadError && (
          <div role="alert" className="alert alert-danger m-3">
            {loadError} <button onClick={()=>load(true)}>Retry</button>
          </div>
        )}
        {error && (
          <p role="alert" className="alert alert-danger m-3">
            {error}
          </p>
        )}
        {message && (
          <p className="alert alert-success m-3" role="status">
            {message}
          </p>
        )}
        {!loaded && !loadError && (
          <p className="p-4" role="status">
            Opening approvals…
          </p>
        )}
        {loaded && visible.length === 0 && (
          <div className="review-empty">
            <span>
              <CheckCheck size={32} />
            </span>
            <h2>{query ? "No matching requests" : "You’re all caught up"}</h2>
            <p>
              {query
                ? "Try a different employee or request type."
                : "New " +
                  (kind === "all"
                    ? ""
                    : groups.find((g) => g[0] === kind)[1].toLowerCase() +
                      " ") +
                  "requests will appear here."}
            </p>
            {query ? (
              <button onClick={() => search("")}>Clear search</button>
            ) : (
              kind !== "all" && (
                <button onClick={() => setKind("all")}>
                  View all requests
                </button>
              )
            )}
          </div>
        )}
        {loaded &&
          visible.map(({ key, label, r, name, path }) => (
            <article key={r._id} className={"review-item " + key} data-selected={selected.includes(signature(r))}>
              <div className="review-person">
                <input type="checkbox" aria-label={'Select '+name+' '+(r.weekly?'week '+dt(r.weekStart):label)}
                  checked={selected.includes(signature(r))}
                  disabled={busy||(!selected.includes(signature(r))&&chosen.length>=50)}
                  onChange={e=>select(e.target.checked?[...selected,signature(r)]:selected.filter(x=>x!==signature(r)))}/>
                <b>
                  {name
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((n) => n[0])
                    .join("")}
                </b>
                <div>
                  <strong>{name}</strong>
                  <small>
                    {r.createdAt ? "Submitted " + dt(r.createdAt) : label}
                  </small>
                </div>
              </div>
              <div className="review-desc">
                <Link to={path}>
                  {key === "requests"
                    ? r.kind
                    : key === "leaves"
                      ? r.leaveType
                      : r.weekly?"Weekly timesheet":"Timesheet change"}{" "}
                  <ArrowUpRight size={13} />
                </Link>
                <div>
                  {key === "requests"
                    ? dt(r.date)
                    : key === "sheets"
                      ? r.weekly?"Week of "+dt(r.weekStart)+" · "+duration(r.totalHours):r.dates.map(dt).join(", ")
                      : dt(r.startDate) +
                        (r.startDate === r.endDate
                          ? ""
                          : " – " + dt(r.endDate))}
                </div>
                {(r.clockIn || r.clockOut) && (
                  <div>
                    {clock(r.clockIn)} – {clock(r.clockOut)}
                  </div>
                )}
                {r.weekly&&r.entries?.length>0&&<details className="review-week"><summary>View entries</summary>
                  {r.entries.map((entry,index)=><div key={index}>
                    <strong>{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][entry.day]} · {entry.task||entry.project||'Work'}</strong>
                    <small>{[entry.project,entry.start&&entry.start+'–'+entry.end,entry.isBreak?'Break':duration(entry.hours),entry.notes].filter(Boolean).join(' · ')}</small>
                  </div>)}
                </details>}
                {r.isHalfDay&&<small>Half day · {r.halfDaySession}</small>}
                {r.reason && <small>{r.reason}</small>}
              </div>
              <div className="decision">
                <button
                  disabled={busy}
                  onClick={() => {
                    setReject(r._id);
                    setReason("");
                  }}
                >
                  Reject
                </button>
                <button
                  className="accept"
                  disabled={busy}
                  onClick={() => decide(key, r, true)}
                >
                  <Check size={16} />{" "}
                  Approve
                </button>
              </div>
              {reject === r._id && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    decide(key, r, false);
                  }}
                >
                  <input
                    required
                    autoFocus
                    placeholder="Reason for rejection"
                    aria-label="Reason for rejection"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                  <button type="button" onClick={() => setReject("")}>
                    Cancel
                  </button>
                  <button
                    className="btn-danger"
                    disabled={busy || !reason.trim()}
                  >
                    Confirm rejection
                  </button>
                </form>
              )}
            </article>
          ))}
      </div>
      <div className="review-links">
        {groups.map(([k, label, path, Icon]) => (
          <Link key={k} to={path}>
            {createElement(Icon,{size:18,'aria-hidden':true})}
            {label} <ArrowUpRight size={15} />
          </Link>
        ))}
      </div>
    </section>
  );
}
export default function ApprovalsPage() {
  return (
    <ProtectedRoute roles={["Admin", "HR", "Manager"]}>
      <Queue />
    </ProtectedRoute>
  );
}
