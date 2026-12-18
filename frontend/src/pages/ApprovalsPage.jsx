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
        month: "short",
        year: "numeric",
      })
    : "";
function Queue() {
  const [params, update] = useSearchParams();
  const kind = ["requests", "sheets", "leaves"].includes(params.get("kind"))
    ? params.get("kind")
    : "all";
  const setKind = (next) => {
    setSelected([]);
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
    [selected, setSelected] = useState([]),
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
        async (path) => (await axios.get(api + path, { signal, fresh })).data,
        user,
      );
      if (signal.aborted) return;
      setData(queue);
      setSelected((ids) =>
        ids.filter((id) => queue.sheets.some((row) => row._id === id)),
      );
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
  useQuietRefresh(load, !busy && !reject);
  async function decide(group, row, approved) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const path =
        group === "requests"
          ? "/workplace/requests/" + row._id
          : group === "sheets"
            ? "/timesheets/" + row._id + "/status"
            : "/leaves/" + row._id;
      const status = !approved
        ? "Rejected"
        : group === "leaves"
          ? row.status === "Pending"
            ? "HR_Approved"
            : "Manager_Approved"
          : "Approved";
      await axios.put(api + path, {
        status,
        decisionNote: approved ? "" : reason,
        rejectReason: approved ? "" : reason,
      });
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
  async function bulk() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await axios.post(api + "/timesheets/bulk-approve", { ids: selected });
      setSelected([]);
      await load();
      setMessage("Selected timesheets approved.");
    } catch (e) {
      setError(e.response?.data?.message || "Approval failed");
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
  const ids = visible.filter((x) => x.key === "sheets").map((x) => x.r._id);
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
                search(e.target.value);
                setSelected([]);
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
            onClick={() => load(true)}
            disabled={busy}
          >
            <RefreshCw size={16} />
          </button>
        </div>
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
        {loaded &&
          !data.legacy &&
          ids.length > 0 &&
          (kind === "sheets" || selected.length > 0) && (
            <div className="review-bulk">
              <label>
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={selected.length === ids.length}
                  onChange={(e) => setSelected(e.target.checked ? ids : [])}
                />{" "}
                Select visible timesheets
              </label>
              <button disabled={busy || !selected.length} onClick={bulk}>
                Approve selected ({selected.length})
              </button>
            </div>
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
            <article key={r._id} className={"review-item " + key}>
              <div className="review-person">
                {key === "sheets" && !data.legacy && (
                  <input
                    type="checkbox"
                    aria-label={"Select timesheet for " + name}
                    checked={selected.includes(r._id)}
                    disabled={busy}
                    onChange={(e) =>
                      setSelected((s) =>
                        e.target.checked
                          ? [...s, r._id]
                          : s.filter((x) => x !== r._id),
                      )
                    }
                  />
                )}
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
                      : "Timesheet"}{" "}
                  <ArrowUpRight size={13} />
                </Link>
                <div>
                  {key === "requests"
                    ? dt(r.date)
                    : key === "sheets"
                      ? "Week of " +
                        dt(r.weekStart) +
                        " · " +
                        r.totalHours +
                        "h"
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
                {r.reason && <small>{r.reason}</small>}
                {key === "sheets" && (
                  <details>
                    <summary>View entries</summary>
                    {(r.entries || [])
                      .filter((e) => e.hours)
                      .map((e, i) => (
                        <p key={i}>
                          {
                            ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][
                              e.day
                            ]
                          }{" "}
                          · {e.project} · {e.task} · {e.hours}h · {e.notes}
                        </p>
                      ))}
                  </details>
                )}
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
                  {key === "leaves" && r.status === "Pending"
                    ? "HR approve"
                    : "Approve"}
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
