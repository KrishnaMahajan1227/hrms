import PunchButton from '../components/PunchButton';
import {
  ArrowUpRight,
  Clock3,
  ChevronRight,
  CheckCircle2,
  FolderKanban,
  Megaphone,
  Inbox,
} from "lucide-react";
import NavIcon from "../components/NavIcon";
import { useContext, useEffect, useState, useRef } from "react";
import useQuietRefresh from "../components/useQuietRefresh";
import { workspaceMenu } from "../components/workspaceMenu.mjs";
import { Link } from "react-router-dom";
import axios from "axios";
import { apiBase } from "../api";
import StaffProfile from "../components/StaffProfile";
import { AuthContext } from "../context/authContext";

export default function DashboardHome() {
  const { user } = useContext(AuthContext);
  const refreshRequest = useRef(null);
  const [punch, setPunch] = useState(null);
  const [punchBusy, setPunchBusy] = useState(false);
  const [punchReady, setPunchReady] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useQuietRefresh(() => setVersion((n) => n + 1), !punchBusy);
  useEffect(() => {
    const controller = new AbortController();
    refreshRequest.current = controller;
    const refresh = async () => {
      try {
        const config = {signal:controller.signal};
        const overview = axios.get(apiBase+'/api/workplace/overview',config).then(({data})=>{
          if (!controller.signal.aborted) setData(data);
        });
        const clock = user.employeeId && user.modules.includes('Attendance')
          ? axios.get(apiBase+'/api/attendance/me/today',config).then(({data})=>{
            if (!controller.signal.aborted) { setPunch(data); setPunchReady(true); }
          }) : null;
        await Promise.all([overview,clock]);
        if (!controller.signal.aborted) setError('');
      } catch {
        if (!controller.signal.aborted)
          setError("Unable to refresh the dashboard.");
      }
    };
    refresh();
    return () => controller.abort();
  }, [version, user.employeeId, user.modules]);
  async function punchNow(type, kind) {
    refreshRequest.current?.abort();
    setPunchBusy(true);
    setError("");
    try {
      const { data } = await axios.post(
        apiBase +
          "/api/attendance/" +
          type,
        kind ? { kind } : {},
      );
      setPunch(data);
    } catch (e) {
      setError(e.response?.data?.message || "Could not record attendance");
    } finally {
      setPunchBusy(false);
      setVersion(n => n + 1);
    }
  }
  const sections = workspaceMenu(user);
  const allowed = new Set(
    sections.flatMap((section) => section.links.map((link) => link.path)),
  );
  const onBreak = punch?.breaks?.some((b) => !b.end);
  const blocked = punch?.status==="On-Leave" && !punch.clockIn;
  const live = punch?.clockIn && !punch.clockOut;
  const links = [
    ["/employees", "Add employee", "?new=1"],
    [
      "/projects",
      ["Manager", "Admin"].includes(user.role) ? "New project" : "My tasks",
      ["Manager", "Admin"].includes(user.role) ? "?new=1" : "?mine=1",
    ],
    ["/timesheets", "My timesheet", "?view=mine"],
    ["/leaves", "My leave", "?view=mine"],
    ["/attendance", "Attendance history", "?view=mine"],
    ["/my-payslips", "My payslips", ""],
  ].filter(([path]) => allowed.has(path));
  return (
    <section className="desk">
      <header className="vista">
        <small>
          {new Date().toLocaleDateString("en-GB", {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
          })}
        </small>
        <h1>Welcome back, {user.name?.trim().split(" ")[0]}.</h1>
      </header>
      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}
      <div className="desk-grid">
        <div>
          {user.employeeId && allowed.has("/attendance") ? (
            <section className="shift">
              <div>
                <strong>
                  <Clock3 size={18} /> Today's attendance
                </strong>
                <Elapsed punch={punch} ready={punchReady} />
                <span role="status">
                  {!punchReady
                    ? "Checking attendance…"
                    : punch?.clockOut
                      ? "Workday complete"
                      : onBreak
                        ? "On break"
                        : live
                          ? "Checked in at " +
                            new Date(punch.clockIn).toLocaleTimeString(
                              "en-US",
                              { hour: "numeric", minute: "2-digit" },
                            )
                          : blocked ? "Approved leave today" : "Ready to check in"}
                </span>
              </div>
              <div className="shift-controls">
                {!punch?.clockOut && !blocked && (
                  <PunchButton action={live?"punch-out":"punch-in"} disabled={!punchReady||punchBusy}
                    onError={setError} onRecord={record=>{refreshRequest.current?.abort();setPunch(record);setVersion(n=>n+1);}}>
                    {live ? "Check out" : "Check in"}
                  </PunchButton>
                )}
                {live && onBreak && (
                  <button disabled={punchBusy} onClick={() => punchNow("break-end")}>
                    End break
                  </button>
                )}
                {live && !onBreak && [["lunch", "Lunch break"], ["short", "Short break"]].map(([kind, label]) => (
                  <button key={kind} disabled={punchBusy} onClick={() => punchNow("break-start", kind)}>
                    {label}
                  </button>
                ))}
                {punch?.clockOut && (
                  <Link to="/attendance?view=mine">
                    View record <ArrowUpRight size={15} />
                  </Link>
                )}
              </div>
            </section>
          ) : (
            !user.employeeId &&
            ["Admin", "HR", "Manager"].includes(user.role) && <StaffProfile />
          )}
          {allowed.has("/approvals") && data && (
            <section className="desk-card">
              <h2>
                <Inbox />
                Awaiting review<Link to="/approvals">View all</Link>
              </h2>
              <div className="queues">
                {[
                  ["requests", "Attendance"],
                  ["sheets", "Timesheets"],
                  ["leaves", "Leave"],
                ]
                  .filter(([k]) =>
                    allowed.has(k === "sheets" ? "/timesheets" : "/" + k),
                  )
                  .map(([k, label]) => (
                    <Link key={k} to={"/approvals?kind=" + k}>
                      <b>{data[k] ?? 0}</b>
                      {label}
                    </Link>
                  ))}
              </div>
            </section>
          )}
          <section className="desk-card">
            <h2>
              <FolderKanban />
              My tasks<Link to="/projects?mine=1">View tasks</Link>
            </h2>
            {data?.tasks?.length ? (
              data.tasks.map((t) => (
                <Link
                  className="desk-row"
                  key={t._id}
                  to={"/projects?project=" + t.projectId._id + "&task=" + t._id}
                >
                  <div>
                    {t.title}
                    <small>
                      {t.projectId.name} · {t.status}
                    </small>
                  </div>
                  <small>Due {t.dueDate?.slice(0, 10)}</small>
                  <ChevronRight />
                </Link>
              ))
            ) : (
              <p>
                {data ? "No open tasks assigned to you." : "Checking tasks…"}
              </p>
            )}
          </section>
        </div>
        <div>
          <section className="desk-card">
            <h2>Quick actions</h2>
            {links.map(([path, label, q]) => (
              <Link className="desk-row" key={path} to={path + q}>
                <NavIcon path={path} />
                {label}
                <ChevronRight />
              </Link>
            ))}
          </section>
          {data?.serviceActions > 0 && (
            <Link className="desk-card reminder" to="/service-desk?view=queue">
              {data.serviceActions} service requests to review{" "}
              <ArrowUpRight size={16} />
            </Link>
          )}
          {user.employeeId &&
            allowed.has("/timesheets") &&
            data?.todayLogged === false && (
              <Link className="desk-card reminder" to="/timesheets?view=mine">
                <CheckCircle2 size={18} /> Fill today’s timesheet <ArrowUpRight size={16} />
              </Link>
            )}
          <section className="desk-card">
            <h2>
              <Megaphone />
              Notices<Link to="/bulletins">View board</Link>
            </h2>
            {data?.updates.length ? (
              data.updates.map((i) => (
                <article key={i._id}>
                  <small>{i.kind}</small>
                  <h3>{i.title}</h3>
                  <p>{i.body}</p>
                </article>
              ))
            ) : (
              <p>
                {data ? "No new notices or reminders." : "Checking notices…"}
              </p>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}
function Elapsed({ punch, ready }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!punch?.clockIn || punch.clockOut) return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [punch]);
  const end = punch?.clockOut ? Date.parse(punch.clockOut) : Date.now();
  const rest = (punch?.breaks || []).reduce(
    (sum, b) => sum + (b.end ? Date.parse(b.end) : end) - Date.parse(b.start),
    0,
  );
  const seconds = punch?.clockIn
    ? Math.max(0, Math.floor((end - Date.parse(punch.clockIn) - rest) / 1000))
    : 0;
  return (
    <div className="elapsed" role="timer" aria-label="Time worked today">
      {ready
        ? [
            Math.floor(seconds / 3600),
            Math.floor(seconds / 60) % 60,
            seconds % 60,
          ]
            .map((n) => String(n).padStart(2, "0"))
            .join(":")
        : "--:--:--"}
    </div>
  );
}
