import { useCallback, useContext, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import axios from "axios";
import { apiBase } from "../api";
import { AuthContext } from "../context/authContext";
import useQuietRefresh from "../components/useQuietRefresh";
import ProtectedRoute from "../components/ProtectedRoute";
import "../styles/projects.css";
import ProjectDialog from "../components/ProjectDialog";
import ReassignDialog from "../components/ReassignDialog";
import MegvicaSetup from "../components/MegvicaSetup";
import ProjectTimeline from "../components/ProjectTimeline";
import { TaskTable, ProjectList } from "../components/TaskTable";
import "../styles/work.css";
import { LogHours, BillingPanel } from "../components/WorkLog";

const api = apiBase + "/api/projects";
const states = ["To Do", "In Progress", "On Hold", "In Review", "Completed"];
const priorities = ["Low", "Medium", "High", "Urgent"];
const today = () => {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
};
const date = (v) => v?.slice(0, 10) || "";
const id = (v) => v?._id || v || "";
const niceDate = (v) => new Date(date(v) + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const initials = (name = "") => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
const initialProject = {
  name: "",
  description: "",
  priority: "Medium",
  client: "",
  status: "Active",
  startDate: today(),
  dueDate: today(),
  memberIds: [],
  ownerUserId: "",
};
const field = (label, children) => (
  <label className="pm-field">
    <span>{label}</span>
    {children}
  </label>
);
const err = (e) =>
  e.response?.data?.message || e.message || "Unable to complete request.";
function Workspace() {
  const { user } = useContext(AuthContext);
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState({ projects: [], tasks: [] }),
    [people, setPeople] = useState([]),
    [managers, setManagers] = useState([]),
    [active, setActive] = useState(params.get("project") || ""),
    [view, setView] = useState("list"),
    [form, setForm] = useState(null),
    [detail, setDetail] = useState(params.get("task") || ""),
    [tab, setTab] = useState(user.employeeId && (user.role === "Employee" || params.get("mine") === "1") ? "mine" : "projects"),
    [history, setHistory] = useState([]),
    [busy, setBusy] = useState(false),
    [loaded, setLoaded] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [transfer, setTransfer] = useState(null);
  const [log, setLog] = useState(null);
  const leader = ["Admin", "Manager"].includes(user.role);
  async function refresh(signal) {
    const { data: d } = await axios.get(api, { signal, fresh: true });
    if (signal?.aborted) return;
    setData(d);
    // No project selected means the overview.
    setActive((a) => (d.projects.some((p) => p._id === a) ? a : ""));
    setLoaded(true);
  }
  useEffect(() => {
    const c = new AbortController();
    refresh(c.signal).catch((e) => !c.signal.aborted && setError(err(e)));
    if (leader)
      axios
        .get(api + "/managers", { signal: c.signal })
        .then((r) => setManagers(r.data))
        .catch((e) => !c.signal.aborted && setError(err(e)));
    if (leader)
      axios
        .get(api + "/roster", { signal: c.signal })
        .then((r) => setPeople(r.data))
        .catch((e) => !c.signal.aborted && setError(err(e)));
    return () => c.abort();
  }, [user._id, leader]);
  useQuietRefresh(() => refresh().catch(() => {}), loaded && !form && !busy && !log && !transfer);
  const selected = data.tasks.find((t) => t._id === detail);
  const historyAllowed = Boolean(selected && (
    id(selected.assigneeId) === user.employeeId ||
    data.projects.some(p => p._id === selected.projectId && p.canManage)
  ));
  useEffect(() => {
    setHistory([]);
    if (!detail || !historyAllowed) return;
    const c = new AbortController();
    axios
      .get(api + "/tasks/" + detail + "/history", { signal: c.signal })
      .then((r) => setHistory(r.data))
      .catch(() => {
        if (!c.signal.aborted) setError("Could not load task history.");
      });
    return () => c.abort();
  }, [detail, historyAllowed, selected?.updatedAt]);
  const projectEdit=useCallback((p)=>{
    setForm({
      kind: "project",
      id: p?._id,
      values: p
        ? {
            ...p,
            startDate: date(p.startDate),
            dueDate: date(p.dueDate),
            ownerUserId: id(p.ownerUserId),
            memberIds: p.memberIds.map(id),
          }
        : {
            ...initialProject,
            startDate: today(),
            dueDate: today(),
            ownerUserId: user._id,
          },
    });
  }, [user._id]);
  useEffect(() => {
    if (leader && loaded && params.get("new") === "1") {
      projectEdit();
      setParams({}, { replace: true });
    }
  }, [leader, loaded, params, projectEdit, setParams]);
  const liveProjects = data.projects.filter((p) => !p.archived);
  const liveTasks = data.tasks.filter((t) => !t.archived && liveProjects.some((p) => p._id === t.projectId));
  const myTasks = liveTasks.filter((t) => id(t.assigneeId) === user.employeeId);
  const seesAll = leader || user.role === "HR";
  const project = data.projects.find((p) => p._id === (selected?.projectId || active));
  const allTasks = data.tasks.filter(
    (t) => t.projectId === project?._id && !t.archived,
  );
  const tasks = allTasks;
  const canManage = Boolean(project?.canManage && !project.archived);
  const canChange = (t) => data.projects.some(p => p._id === t.projectId && !p.archived &&
    (p.canManage || id(t.assigneeId) === user.employeeId));
  const logged = new Map((project?.loggedByEmployee || []).map(e => [e.employeeId, e]));
  const teamHours = project?.canManage || user.role === 'HR';
  const workload = new Map([...logged].map(([key, e]) => [key, e.name]));
  for (const t of tasks) workload.set(id(t.assigneeId), t.assigneeId?.name || 'Unassigned');
  function reviewTransfer(rows, clear) {
    setError('');
    setMessage('');
    setTransfer({ rows, clear });
  }
  async function reassign(payload) {
    setBusy(true);
    try {
      const { data: result } = await axios.patch(api + '/tasks/reassign', payload);
      transfer.clear?.();
      setTransfer(null);
      setMessage(result.count + (result.count === 1 ? ' task' : ' tasks') + ' reassigned to ' + result.name + '.');
      // A refresh failure after a successful transfer should never invite a second submission.
      await refresh().catch(() => setError('Tasks reassigned. Refresh to see the latest list.'));
    } catch (e) {
      await refresh().catch(() => {});
      throw e;
    } finally {
      setBusy(false);
    }
  }
  // Only a project has a timeline; its tasks do not.
  const daysLeft = project ? Math.round((Date.parse(date(project.dueDate)) - Date.parse(today())) / 86400000) : 0;
  const late = daysLeft < 0 && project?.progress < 100;
  const update = (key, value) =>
    setForm((f) => ({ ...f, values: { ...f.values, [key]: value } }));
  async function act(fn, msg) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const r = await fn();
      await refresh();
      setMessage(msg);
      return r;
    } catch (e) {
      setError(err(e));
      return null;
    } finally {
      setBusy(false);
    }
  }
  function taskEdit(t, parentId = "") {
    setForm({
      kind: "task",
      id: t?._id,
      values: t
        ? {
            ...t,
            assigneeId: id(t.assigneeId),
            previousAssignee: id(t.assigneeId),
            parentId: id(t.parentId),
          }
        : {
            title: "",
            description: "",
            assigneeId: "",
            priority: "Medium",
            estimatedHours: 0,
            parentId,
          },
    });
  }
  function open(projectId) {
    setActive(projectId);
    setDetail("");
    setForm(null);
    setView("list");
    window.scrollTo(0, 0);
  }
  async function save(e) {
    e.preventDefault();
    const { kind, id, values } = form;
    const target =
      kind === "project"
        ? id
          ? api + "/" + id
          : api
        : id
          ? api + "/tasks/" + id
          : api + "/" + project._id + "/tasks";
    const payload =
      kind === "project"
        ? {
            name: values.name,
            description: values.description,
            priority: values.priority,
            startDate: values.startDate,
            dueDate: values.dueDate,
            ownerUserId: values.ownerUserId,
            client: values.client,
            status: values.status,
            memberIds: values.memberIds,
            archived: !!values.archived,
          }
        : {
            title: values.title,
            description: values.description,
            assigneeId: values.assigneeId,
            previousAssignee: values.previousAssignee,
            priority: values.priority,
            estimatedHours: values.estimatedHours,
            parentId: values.parentId,
          };
    const r = await act(
      () => axios[id ? "put" : "post"](target, payload),
      kind === "project" ? "Project saved" : id && values.previousAssignee !== values.assigneeId ? "Task reassigned" : "Task assigned",
    );
    if (r) {
      if (kind === "project") setActive(r.data._id);
      setForm(null);
    }
  }
  async function status(t, next) {
    if (!canChange(t)) return;
    await act(
      () =>
        axios.patch(api + "/tasks/" + t._id + "/status", {
          status: next,
        }),
      "Task updated",
    );
  }
  async function remove(kind, row) {
    const count = kind === "project"
      ? data.tasks.filter((t) => t.projectId === row._id).length
      : data.tasks.filter((t) => t.parentId === row._id).length;
    const extra = kind === "project"
      ? ` and its ${count} task(s)`
      : count ? ` and its ${count} subtask(s)` : "";
    if (!window.confirm(
      `Delete "${row.name || row.title}"${extra}? This cannot be undone. Hours already recorded stay in timesheets.`,
    )) return;
    const r = await act(
      () => axios.delete(api + (kind === "project" ? "/" : "/tasks/") + row._id),
      kind === "project" ? "Project deleted" : "Task deleted",
    );
    if (r) setDetail("");
  }
  return (
    <section className="pm-page wk">
      <header className="pm-heading wk-title">
        <div>
          <h1>Projects & tasks</h1>
          <p>{user.role === "Employee" ? "Your tasks and projects." : "Projects, team tasks and progress."}</p>
        </div>
        <div className="pm-actions">
          {user.employeeId && (
            <>
              <button onClick={() => setLog({ isNew: true })}>+ Add my task</button>
              <button className="pm-primary" onClick={() => setLog({})}>Log hours</button>
            </>
          )}
        {leader && (
          <>
            {data.canImportMegvica && <MegvicaSetup disabled={busy || !!form}
              onApplied={async (crmId) => {
                await refresh();
                open(crmId);
              }}
            />}
            <button className="pm-primary" onClick={() => projectEdit()}>
              + New project
            </button>
          </>
        )}
        </div>
      </header>
      {error && (
        <p className="pm-alert" role="alert">
          {error}
          <button
            onClick={() => {
              setError("");
              refresh().catch((e) => setError(err(e)));
              if(leader) axios.get(api+'/roster').then(r=>setPeople(r.data)).catch(e=>setError(err(e)));
            }}
          >
            Retry
          </button>
        </p>
      )}
      {message && (
        <p className="pm-success" role="status">
          {message}
        </p>
      )}
      {!project && !loaded && <p role="status">{error ? "Project list unavailable. Use Retry above." : "Opening projects…"}</p>}
      {!active && loaded && (
        <>
          <nav className="wk-tabs" aria-label="Projects view">
            {[
              ...(user.employeeId ? [["mine", "My tasks", myTasks.filter((t) => t.status !== "Completed").length]] : []),
              ...(seesAll ? [["all", "Team tasks", liveTasks.filter((t) => t.status !== "Completed").length]] : []),
              ["projects", "Projects", liveProjects.length],
            ].map(([key, label, count]) => (
              <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{label} <span>{count}</span></button>
            ))}
          </nav>
          {tab === "projects" ? (
            <ProjectList projects={data.projects} today={today()} onOpen={open} />
          ) : (
            <TaskTable key={tab} tasks={tab === "mine" ? myTasks : liveTasks} projects={liveProjects} group="project"
              people={tab === "all"} userEmployeeId={user.employeeId} busy={busy}
              onReassign={leader && tab === "all" ? reviewTransfer : undefined}
              onOpen={setDetail} onOpenProject={open} onStatus={status} onLog={(t) => setLog({ taskId: t._id })} />
          )}
        </>
      )}
      {active && project && (
        <section aria-label="Project workspace">
          <div className="wk-crumb">
            <button className="wk-link" onClick={() => { setActive(""); setTab("projects"); }}>← All projects</button>
            <select aria-label="Switch project" value={project._id} onChange={(e) => open(e.target.value)}>
              {data.projects.map((p) => <option key={p._id} value={p._id}>{p.name}{p.archived ? " (archived)" : ""}</option>)}
            </select>
          </div>
          <div className="wk-card wk-head">
            <div className="wk-head-top">
              <div>
                <h2>{project.name}</h2>
                <p className="wk-meta">
                  <span className="wk-badge" data-v={project.status || "Active"}>{project.status || "Active"}</span>
                  <span className="wk-badge" data-v={project.priority}>{project.priority} priority</span>
                  <span>{niceDate(project.startDate)} – {niceDate(project.dueDate)}</span>
                  <span>{project.ownerUserId?.name}</span>
                  {project.client && <span>{project.client}</span>}
                </p>
              </div>
              <div className="pm-actions">
                {project.canManage && (
                  <button className="pm-danger" disabled={busy} onClick={() => remove("project", project)}>Delete</button>
                )}
                {project.canManage && <button onClick={() => projectEdit(project)}>Edit project</button>}
                {canManage && <button className="pm-primary" onClick={() => taskEdit()}>+ Add task</button>}
              </div>
            </div>
            {project.description && <p className="wk-desc">{project.description}</p>}
            <dl className="wk-stats">
              <div className="wide"><dt>Progress</dt><dd><progress max="100" value={project.progress} aria-label="Project progress" /> {project.progress}%</dd></div>
              <div><dt>Tasks done</dt><dd>{project.completed} / {project.taskCount}</dd></div>
              {project.status === "Completed" || project.progress === 100
                ? <div><dt>Deadline</dt><dd>{niceDate(project.dueDate)}</dd></div>
                : <div className={late ? "late" : ""}><dt>{late ? "Days overdue" : "Days left"}</dt><dd>{Math.abs(daysLeft)}</dd></div>}
              <div><dt>{teamHours ? "Hours logged" : "My hours"}</dt><dd>{[...logged.values()].reduce((s, e) => s + e.hours, 0).toFixed(1)}</dd></div>
              <div><dt>Team</dt><dd className="wk-team" title={(project.memberIds || []).filter(Boolean).map((p) => p.name).join(", ")}>
                {(project.memberIds || []).filter(Boolean).slice(0, 5).map((p) => <i key={p._id}>{initials(p.name)}</i>)}
                {(project.memberIds || []).length > 5 && <i>+{project.memberIds.length - 5}</i>}
              </dd></div>
            </dl>
          </div>
          <nav className="wk-tabs" aria-label="Task view">
            {["list", "board", "timeline", "workload", ...(project.canManage ? ["billing"] : [])].map((v) => (
              <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>
                {{ list: "Tasks", board: "Board", timeline: "Timeline", workload: "Team workload", billing: "Hours & billing" }[v]}
              </button>
            ))}
          </nav>
          {view === "list" && (
            <TaskTable key={project._id} tasks={allTasks} projects={[project]} group={seesAll || project.canManage ? "person" : "none"}
              people={seesAll || project.canManage} userEmployeeId={user.employeeId} busy={busy}
              onReassign={canManage ? reviewTransfer : undefined}
              onOpen={setDetail} onStatus={status} onLog={(t) => setLog({ taskId: t._id })} />
          )}
              {view === "board" && (
                <div className="pm-board">
                  {states.map((s) => (
                    <section
                      className="pm-lane"
                      key={s}
                      onDragOver={(e) => {
                        if (!busy) e.preventDefault();
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const t = tasks.find(
                          (t) => t._id === e.dataTransfer.getData("text/plain"),
                        );
                        if (t && canChange(t) && t.status !== s) status(t, s);
                      }}
                    >
                      <h3>
                        {s}{" "}
                        <span>
                          {tasks.filter((t) => t.status === s).length}
                        </span>
                      </h3>
                      {tasks
                        .filter((t) => t.status === s)
                        .map((t) => (
                          <article
                            key={t._id}
                            className="pm-task"
                            draggable={canChange(t) && !busy}
                            onDragStart={(e) =>
                              e.dataTransfer.setData("text/plain", t._id)
                            }
                          >
                            <button
                              onClick={() => setDetail(t._id)}
                              className="pm-task-title"
                            >
                              {t.parentId ? "↳ " : ""}
                              {t.title}
                            </button>
                            <small>{t.assigneeId?.name || "Unassigned"}</small>
                            <progress max="100" value={t.progress} />
                            <div className="pm-task-meta">
                              <span>{t.progress}%</span>
                              <span>
                                {t.actualHours.toFixed(1)}/{t.estimatedHours}h
                              </span>
                            </div>
                            <span className="pm-chip" data-v={t.priority}>{t.priority}</span>
                          </article>
                        ))}
                    </section>
                  ))}
                </div>
              )}
          {view === "timeline" && (
            <div className="wk-card pad">
              <ProjectTimeline projects={liveProjects} activeId={project._id} today={today()} onOpen={open} />
            </div>
          )}
          {view === "billing" && project.canManage && <div className="wk-card pad"><BillingPanel key={project._id} projectId={project._id} /></div>}
              {view === "workload" && (
                <div className="pm-table">
                  <table>
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Open tasks</th>
                        <th>Completed</th>
                        <th>Estimated hours</th>
                        <th>Logged hours</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...workload].map(([key, name]) => {
                        const rows = tasks.filter(
                          (t) => id(t.assigneeId) === key,
                        );
                        return (
                          <tr key={key}>
                            <td>{name}</td>
                            <td>
                              {
                                rows.filter((t) => t.status !== "Completed")
                                  .length
                              }
                            </td>
                            <td>
                              {
                                rows.filter((t) => t.status === "Completed")
                                  .length
                              }
                            </td>
                            <td>
                              {rows.reduce((s, t) => s + t.estimatedHours, 0)}
                            </td>
                            <td>
                              {(logged.get(key)?.hours || 0).toFixed(1)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
        </section>
      )}
      {transfer && (
        <ReassignDialog tasks={transfer.rows} projects={data.projects} roster={people} busy={busy}
          close={() => setTransfer(null)} submit={reassign} />
      )}
      {log && (
        <LogHours start={log} data={data} employeeId={user.employeeId} close={() => setLog(null)}
          done={async (msg) => { setLog(null); setMessage(msg); await refresh().catch((e) => setError(err(e))); }} />
      )}
      {form && (
        <ProjectDialog close={() => setForm(null)}>
          <form className="pm-modal" onSubmit={save}>
            <header>
              <h2 id="project-dialog-title">
                {form.id ? "Edit" : "New"} {form.kind}
              </h2>
              <button
                type="button"
                onClick={() => setForm(null)}
                aria-label="Close"
              >
                ×
              </button>
            </header>
            <div className="pm-form-body">
              {error && (
                <p className="pm-alert" role="alert">
                  {error}
                </p>
              )}
              {field(
                form.kind === "project" ? "Project name" : "Task title",
                <input
                  required
                  maxLength={140}
                  value={
                    form.values[form.kind === "project" ? "name" : "title"]
                  }
                  onChange={(e) =>
                    update(
                      form.kind === "project" ? "name" : "title",
                      e.target.value,
                    )
                  }
                />,
              )}
              {field(
                "Description",
                <textarea
                  rows={3}
                  value={form.values.description}
                  onChange={(e) => update("description", e.target.value)}
                />,
              )}
              <div className="pm-form-grid">
                {form.kind === "project" && (
                  <>
                    {field(
                      "Start date",
                      <input
                        type="date"
                        required
                        value={form.values.startDate}
                        onChange={(e) => update("startDate", e.target.value)}
                      />,
                    )}
                    {field(
                      "Deadline",
                      <input
                        type="date"
                        required
                        min={form.values.startDate}
                        value={form.values.dueDate}
                        onChange={(e) => update("dueDate", e.target.value)}
                      />,
                    )}
                  </>
                )}
                {field(
                  "Priority",
                  <select
                    value={form.values.priority}
                    onChange={(e) => update("priority", e.target.value)}
                  >
                    {priorities.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>,
                )}
                {form.kind === "task" ? (
                  <>
                    {field(
                      "Assigned to",
                      <select
                        required
                        disabled={form.values.status === "Completed" || project.status === "Completed"}
                        value={form.values.assigneeId}
                        onChange={(e) => update("assigneeId", e.target.value)}
                      >
                        <option value="">Select employee</option>
                        {(project.memberIds||[]).filter(Boolean)
                          .filter((m) => people.some((p) => p._id === m._id))
                          .map((p) => (
                            <option key={p._id} value={p._id}>
                              {p.name}
                            </option>
                          ))}
                      </select>,
                    )}
                    {field(
                      "Estimated hours",
                      <input
                        type="number"
                        min="0"
                        step=".25"
                        value={form.values.estimatedHours}
                        onChange={(e) =>
                          update("estimatedHours", e.target.value)
                        }
                      />,
                    )}
                    {field(
                      "Parent task (optional)",
                      <select
                        value={form.values.parentId || ""}
                        onChange={(e) => update("parentId", e.target.value)}
                      >
                        <option value="">No parent</option>
                        {allTasks
                          .filter((t) => !t.parentId && t._id !== form.id)
                          .map((t) => (
                            <option key={t._id} value={t._id}>
                              {t.title}
                            </option>
                          ))}
                      </select>,
                    )}
                  </>
                ) : (
                  <>
                    {field(
                      "Project manager",
                      <select
                        value={form.values.ownerUserId}
                        onChange={(e) => update("ownerUserId", e.target.value)}
                      >
                        {!managers.some((m) => m._id === form.values.ownerUserId) && (
                          <option value={form.values.ownerUserId}>Current manager</option>
                        )}
                        {managers.map((m) => (
                          <option key={m._id} value={m._id}>
                            {m._id === user._id ? "Me" : m.name + " (" + m.role + ")"}
                          </option>
                        ))}
                      </select>,
                    )}
                    {field(
                      "Project status",
                      <select
                        value={form.values.status || "Active"}
                        onChange={(e) => update("status", e.target.value)}
                      >
                        {["Planned", "Active", "On Hold", "Completed"].map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>,
                    )}
                    {field(
                      "Client or department",
                      <input
                        maxLength={140}
                        value={form.values.client || ""}
                        onChange={(e) => update("client", e.target.value)}
                      />,
                    )}
                  </>
                )}
              </div>
              {form.kind === "project" && (
                <>
                  <fieldset>
                    <legend>Team members</legend>
                    <div className="pm-members">
                      {people.map((p) => (
                        <label key={p._id}>
                          <input
                            type="checkbox"
                            checked={form.values.memberIds.includes(p._id)}
                            onChange={(e) =>
                              update(
                                "memberIds",
                                e.target.checked
                                  ? [...form.values.memberIds, p._id]
                                  : form.values.memberIds.filter(
                                      (id) => id !== p._id,
                                    ),
                              )
                            }
                          />
                          {p.name} <small>{p.department}</small>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  {form.id && (
                    <label>
                      <input
                        type="checkbox"
                        checked={!!form.values.archived}
                        onChange={(e) => update("archived", e.target.checked)}
                      />{" "}
                      Archive (completed projects only)
                    </label>
                  )}
                </>
              )}
            </div>
            <footer>
              <button type="button" onClick={() => setForm(null)}>
                Cancel
              </button>
              <button className="pm-primary" disabled={busy}>
                Save {form.kind}
              </button>
            </footer>
          </form>
        </ProjectDialog>
      )}
      {selected && project && !form && !transfer && (
        <ProjectDialog close={() => setDetail("")}>
          <section className="pm-modal">
            <header>
              <h2 id="project-dialog-title">{selected.title}</h2>
              <button onClick={() => setDetail("")} aria-label="Close">
                ×
              </button>
            </header>
            <div className="pm-form-body">
              {error && (
                <p className="pm-alert" role="alert">
                  {error}
                </p>
              )}
              {message && <p className="pm-success">{message}</p>}
              <p className="pm-task-description">{selected.description}</p>
              <div className="pm-task-meta">
                <span>{selected.assigneeId?.name}</span>
                <span>{selected.progress}% done</span>
                <span>
                  {selected.actualHours.toFixed(1)} / {selected.estimatedHours}h
                  · {selected.approvedHours.toFixed(1)}h approved
                </span>
              </div>
              {canChange(selected) && !project.archived && (
                <div className="pm-inline">
                  {field(
                    "Status",
                    <select value={selected.status} disabled={busy} onChange={(e) => status(selected, e.target.value)}>
                      {states.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>,
                  )}
                  <small>Progress updates by itself from timesheet hours and status.</small>
                </div>
              )}
              {canManage && (
                <div className="pm-actions">
                  <button onClick={() => taskEdit(selected)}>
                    Edit task
                  </button>
                  {!selected.archived && selected.assigneeId?._id && selected.status !== "Completed" && project.status !== "Completed" && (
                    <button disabled={busy} onClick={() => reviewTransfer([selected])}>Reassign</button>
                  )}
                  {!selected.parentId && (
                    <button onClick={() => taskEdit(null, selected._id)}>
                      + Subtask
                    </button>
                  )}
                  <button
                    className="pm-danger"
                    disabled={busy}
                    onClick={() => remove("task", selected)}
                  >
                    Delete task
                  </button>
                </div>
              )}
              {id(selected.assigneeId) === user.employeeId &&
                !project.archived && (
                  <div className="pm-actions">
                    <button className="pm-primary" onClick={() => { setDetail(""); setLog({ taskId: selected._id }); }}>Log hours</button>
                    <Link to="/timesheets?view=mine">Open timesheet</Link>
                  </div>
                )}
              <h3>Comments</h3>
              {selected.comments?.map((c) => (
                <article className="pm-comment" key={c._id}>
                  <strong>{c.authorName}</strong>
                  <small>{new Date(c.at).toLocaleString()}</small>
                  <p>{c.text}</p>
                  {c.attachment && (
                    <a href={c.attachment} target="_blank" rel="noreferrer">
                      Attachment
                    </a>
                  )}
                </article>
              ))}
              {canChange(selected) && !project.archived && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const f = e.currentTarget;
                    const r = await act(
                      () =>
                        axios.post(
                          api + "/tasks/" + selected._id + "/comments",
                          Object.fromEntries(new FormData(f)),
                        ),
                      "Comment saved",
                    );
                    if (r) f.reset();
                  }}
                >
                  {field("Comment", <textarea name="text" rows={2} />)}
                  {field(
                    "Attachment link (optional)",
                    <input name="attachment" type="url" />,
                  )}
                  <button disabled={busy}>Post comment</button>
                </form>
              )}
              {history.length > 0 && (
                <details>
                  <summary>Activity history</summary>
                  {history.map((h) => (
                    <p key={h._id}>
                      {h.details?.fromName && h.details?.toName ? 'Reassigned from ' + h.details.fromName + ' to ' + h.details.toName : h.action} · {h.userId?.name} ·{" "}
                      {new Date(h.createdAt).toLocaleString()}
                    </p>
                  ))}
                </details>
              )}
            </div>
            <footer>
              <button onClick={() => setDetail("")}>Close</button>
            </footer>
          </section>
        </ProjectDialog>
      )}
    </section>
  );
}
export default function ProjectsPage() {
  return (
    <ProtectedRoute roles={["Admin", "HR", "Manager", "Employee"]}>
      <Workspace />
    </ProtectedRoute>
  );
}
