import { useCallback, useContext, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import axios from "axios";
import { apiBase } from "../api";
import { AuthContext } from "../context/authContext";
import useQuietRefresh from "../components/useQuietRefresh";
import ProtectedRoute from "../components/ProtectedRoute";
import "../styles/projects.css";
import ProjectDialog from "../components/ProjectDialog";
import MegvicaSetup from "../components/MegvicaSetup";
import ProjectTimeline from "../components/ProjectTimeline";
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
    [mine, setMine] = useState(
      user.role === "Employee" || params.get("mine") === "1",
    ),
    [query, setQuery] = useState(""),
    [form, setForm] = useState(null),
    [detail, setDetail] = useState(params.get("task") || ""),
    [history, setHistory] = useState([]),
    [busy, setBusy] = useState(false),
    [loaded, setLoaded] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [projectSearch, filterProjects] = useState("");
  const [log, setLog] = useState(null);
  const leader = ["Admin", "Manager"].includes(user.role);
  async function refresh(signal) {
    const { data: d } = await axios.get(api, { signal });
    if (signal?.aborted) return;
    setData(d);
    const currentDate = today();
    const currentPlans = new Set(d.tasks.filter(t=>t.plannedDates?.includes(currentDate) && t.status!=="Completed" && !t.archived).map(t=>t.projectId));
    setActive((a) =>
      d.projects.some((p) => p._id === a)
        ? a
        : d.projects.find((p) => !p.archived && currentPlans.has(p._id))?._id ||
          d.projects.find((p) => !p.archived)?._id || d.projects[0]?._id || "",
    );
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
  useQuietRefresh(() => refresh().catch(() => {}), loaded && !form && !busy && !log);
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
  }, [detail, historyAllowed]);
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
  const myWork = data.tasks.filter(
    (t) =>
      id(t.assigneeId) === user.employeeId &&
      !t.historyOnly && t.status !== "Completed" &&
      !t.archived &&
      data.projects.some((p) => p._id === t.projectId && !p.archived),
  );
  const project = data.projects.find((p) => p._id === (selected?.projectId || active));
  const allTasks = data.tasks.filter(
    (t) => t.projectId === project?._id && !t.archived,
  );
  const tasks = allTasks.filter(
    (t) =>
      (!mine || id(t.assigneeId) === user.employeeId) &&
      (!query ||
        [t.title, t.assigneeId?.name, t.description]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase())),
  );
  const canManage = Boolean(project?.canManage && !project.archived);
  const canChange = (t) => canManage || id(t.assigneeId) === user.employeeId;
  const overdue = (t) => !t.historyOnly && t.status !== "Completed" && date(t.dueDate) < today();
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
            startDate: date(t.startDate),
            dueDate: date(t.dueDate),
            parentId: id(t.parentId),
          }
        : {
            title: "",
            description: "",
            assigneeId: "",
            priority: "Medium",
            startDate: date(project.startDate),
            dueDate: date(project.dueDate),
            estimatedHours: 0,
            parentId,
          },
    });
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
            shiftTasks: !!values.shiftTasks,
            memberIds: values.memberIds,
            archived: !!values.archived,
          }
        : {
            title: values.title,
            description: values.description,
            assigneeId: values.assigneeId,
            priority: values.priority,
            startDate: values.startDate,
            dueDate: values.dueDate,
            estimatedHours: values.estimatedHours,
            parentId: values.parentId,
          };
    const r = await act(
      () => axios[id ? "put" : "post"](target, payload),
      kind === "project" ? "Project saved" : "Task assigned",
    );
    if (r) {
      if (kind === "project") setActive(r.data._id);
      setForm(null);
    }
  }
  async function status(t, next, progress) {
    if (!canChange(t) || project.archived) return;
    await act(
      () =>
        axios.patch(api + "/tasks/" + t._id + "/status", {
          status: next,
          progress,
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
  const stats = [
    ["Tasks", allTasks.length],
    ["Completed", allTasks.filter((t) => t.status === "Completed").length],
    ["Overdue", allTasks.filter(overdue).length],
    [
      "Logged hours",
      allTasks.reduce((s, t) => s + t.actualHours, 0).toFixed(1),
    ],
  ];
  return (
    <section className="pm-page">
      <header className="pm-heading">
        <div>
          <h1>Projects & tasks</h1>
          <p>Plan work, track progress and log hours in one place.</p>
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
                setActive(crmId);
                setDetail("");
                setMine(false);
                setQuery("");
                filterProjects("");
                await refresh();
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
      {myWork.length > 0 && (
        <details className="pm-my-work" open>
          <summary>My work ({myWork.length})</summary>
          <ul>
            {myWork.map((t) => (
              <li key={t._id}>
                <div>
                  <button className="pm-link" onClick={() => { setActive(t.projectId); setDetail(t._id); }}>{t.title}</button>
                  <small>{data.projects.find((p) => p._id === t.projectId)?.name}</small>
                </div>
                <span className={overdue(t) ? "pm-chip pm-late" : "pm-chip"}>Due {date(t.dueDate)}</span>
                <select aria-label={"Status of " + t.title} data-v={t.status} value={t.status} disabled={busy}
                  onChange={(e) => act(() => axios.patch(api + "/tasks/" + t._id + "/status", { status: e.target.value }), "Task updated")}>
                  {states.map((s) => <option key={s}>{s}</option>)}
                </select>
                <span>{t.actualHours.toFixed(1)}h logged</span>
                <button onClick={() => setLog({ taskId: t._id })}>Log hours</button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="pm-layout">
        <aside className="pm-sidebar">
          <h2>Projects</h2>
          {data.projects.length > 3 && (
            <input
              className="project-filter"
              type="search"
              aria-label="Find a project"
              placeholder="Find project"
              value={projectSearch}
              onChange={(e) => filterProjects(e.target.value)}
            />
          )}
          {data.projects
            .filter((p) =>
              p.name.toLowerCase().includes(projectSearch.trim().toLowerCase()),
            )
            .map((p) => (
              <button
                className={
                  p._id === project?._id ? "pm-project active" : "pm-project"
                }
                key={p._id}
                onClick={() => {
                  setActive(p._id);
                  setDetail("");
                  setForm(null);
                }}
              >
                <strong>{p.name}</strong>
                <small>
                  {p.archived
                    ? "Archived"
                    : p.ownerUserId?.name || "Project manager"}{" "}
                  · {p.progress}%
                </small>
                <progress value={p.progress} max="100" />
              </button>
            ))}
          {loaded && !data.projects.length && <p>No projects yet.</p>}
        </aside>
        <section className="pm-content" aria-label="Project workspace">
          {project ? (
            <>
              <div className="pm-project-head">
                <div>
                  <h2>{project.name}</h2>
                  <div className="pm-chips">
                    <span className="pm-chip" data-v={project.status || "Active"}>{project.status || "Active"}</span>
                    <span className="pm-chip" data-v={project.priority}>{project.priority} priority</span>
                    <span className="pm-chip">Due {date(project.dueDate)}</span>
                    {project.client && <span className="pm-chip">{project.client}</span>}
                  </div>
                  {project.description && <p>{project.description}</p>}
                  <div className="pm-chips" aria-label="Team">
                    {(project.memberIds || []).filter(Boolean).map((p) => (
                      <span className="pm-person" key={p._id}>{p.name}</span>
                    ))}
                  </div>
                  <div className="pm-overall">
                    <progress max="100" value={project.progress} aria-label="Project progress" />
                    <strong>{project.progress}% complete</strong>
                  </div>
                </div>
                <div className="pm-actions">
                  {project.canManage && (
                    <button onClick={() => projectEdit(project)}>
                      Edit project
                    </button>
                  )}
                  {project.canManage && (
                    <button
                      className="pm-danger"
                      disabled={busy}
                      onClick={() => remove("project", project)}
                    >
                      Delete project
                    </button>
                  )}
                  {canManage && (
                    <button className="pm-primary" onClick={() => taskEdit()}>
                      + Add task
                    </button>
                  )}
                </div>
              </div>
              <div className="pm-stats">
                {stats.map(([label, value]) => (
                  <div key={label}>
                    <small>{label}</small>
                    <strong>{value}</strong>
                  </div>
                ))}
              </div>
              <div className="pm-toolbar">
                <div className="pm-toggle">
                  {["list", "board", "timeline", "workload", ...(project.canManage ? ["billing"] : [])].map((v) => (
                    <button
                      key={v}
                      aria-pressed={view === v}
                      onClick={() => setView(v)}
                    >
                      {v === "billing"
                        ? "Hours & billing"
                        : v === "board"
                        ? "Board"
                        : v === "list"
                          ? "List"
                          : v === "timeline"
                            ? "Timeline"
                          : "Team workload"}
                    </button>
                  ))}
                </div>
                <label className="pm-mine">
                  <input
                    type="checkbox"
                    checked={mine}
                    onChange={(e) => setMine(e.target.checked)}
                  />{" "}
                  My tasks
                </label>
                <input
                  aria-label="Search tasks"
                  placeholder="Search tasks"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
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
                              <span className={overdue(t) ? "pm-overdue" : ""}>
                                {date(t.dueDate)}
                              </span>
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
              {view === "list" && (
                <div className="pm-table pm-list">
                  <table>
                    <thead>
                      <tr>
                        <th>Task</th>
                        <th>Assigned to</th>
                        <th>Due</th>
                        <th>Status</th>
                        <th>Progress</th>
                        <th>Hours</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tasks.map((t) => (
                        <tr key={t._id}>
                          <td>
                            <button
                              className="pm-link"
                              onClick={() => setDetail(t._id)}
                            >
                              {t.title}
                            </button>
                            {t.selfAdded && <span className="pm-chip">Self-added</span>}
                          </td>
                          <td data-label="Assigned to">{t.assigneeId?.name || "Unassigned"}</td>
                          <td data-label="Due" className={overdue(t) ? "pm-overdue" : ""}>
                            {date(t.dueDate)}
                          </td>
                          <td data-label="Status">
                            {canChange(t) && !project.archived ? (
                              <select aria-label={"Status of " + t.title} data-v={t.status} value={t.status} disabled={busy}
                                onChange={(e) => status(t, e.target.value)}>
                                {states.map((s) => <option key={s}>{s}</option>)}
                              </select>
                            ) : (
                              <span className="pm-chip" data-v={t.status}>{t.status}</span>
                            )}
                          </td>
                          <td data-label="Progress">
                            <progress max="100" value={t.progress} /> {t.progress}%
                          </td>
                          <td data-label="Hours">
                            {t.actualHours.toFixed(1)} / {t.estimatedHours}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!tasks.length && <p>{allTasks.length ? "No tasks match your search or filter." : canManage ? "No tasks yet. Choose “+ Add task” to assign the first one." : "No tasks yet."}</p>}
                </div>
              )}
              {view === "timeline" && (
                <ProjectTimeline project={project} tasks={tasks} today={today()} onOpen={setDetail} />
              )}
              {view === "billing" && project.canManage && <BillingPanel key={project._id} projectId={project._id} />}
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
                      {[
                        ...new Map(
                          tasks.map((t) => [
                            id(t.assigneeId),
                            t.assigneeId?.name,
                          ]),
                        ).entries(),
                      ].map(([key, name]) => {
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
                              {rows
                                .reduce((s, t) => s + t.actualHours, 0)
                                .toFixed(1)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : (
            <div className="pm-empty">
              {!loaded ? (
                error ? "Project list unavailable. Use Retry above." : "Opening projects…"
              ) : data.projects.length ? (
                "Select a project to see its tasks."
              ) : leader ? (
                <>
                  <h2>Start your first project</h2>
                  <p>Choose the team and deadline, then assign tasks.</p>
                  <button className="pm-primary" onClick={() => projectEdit()}>
                    Create project
                  </button>
                </>
              ) : (
                <>
                  <h2>No projects assigned yet</h2>
                  <p>
                    Projects will appear here when your manager adds you to the
                    team.
                  </p>
                </>
              )}
            </div>
          )}
        </section>
      </div>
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
                        checked={!!form.values.shiftTasks}
                        onChange={(e) => update("shiftTasks", e.target.checked)}
                      />{" "}
                      Move open task dates with the new project dates
                    </label>
                  )}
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
      {selected && project && !form && (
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
                <span>Due {date(selected.dueDate)}</span>
                <span>
                  {selected.actualHours.toFixed(1)} / {selected.estimatedHours}h
                  · {selected.approvedHours.toFixed(1)}h approved
                </span>
              </div>
              {canChange(selected) && !project.archived && (
                <form
                  className="pm-inline"
                  key={selected._id + selected.updatedAt}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    status(
                      selected,
                      f.get("status"),
                      Number(f.get("progress")),
                    );
                  }}
                >
                  {field(
                    "Status",
                    <select name="status" defaultValue={selected.status}>
                      {states.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>,
                  )}
                  {field(
                    "Progress %",
                    <input
                      type="number"
                      min="0"
                      max="100"
                      name="progress"
                      defaultValue={selected.progress}
                    />,
                  )}
                  <button disabled={busy} className="pm-primary">
                    Update
                  </button>
                </form>
              )}
              {canManage && (
                <div className="pm-actions">
                  <button onClick={() => taskEdit(selected)}>
                    Edit / reassign
                  </button>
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
                  <form
                    className="pm-log"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const f = e.currentTarget;
                      const values = Object.fromEntries(new FormData(f));
                      const r = await act(
                        () =>
                          axios.put(
                            api + "/tasks/" + selected._id + "/worklog",
                            values,
                          ),
                        "Hours saved to your timesheet",
                      );
                      if (r) f.reset();
                    }}
                  >
                    <h3>Log work</h3>
                    <p>
                      Hours replace the entry for this task and date in your
                      draft timesheet.
                    </p>
                    <div className="pm-form-grid">
                      {field(
                        "Date",
                        <input
                          name="date"
                          type="date"
                          key={selected._id}
                          defaultValue={selected.historyOnly || selected.plannedDates?.length
                            ? (today() > date(selected.dueDate) ? date(selected.dueDate) : today() < date(selected.startDate) ? "" : today())
                            : today()}
                          min={selected.historyOnly || selected.plannedDates?.length ? date(selected.startDate) : undefined}
                          max={(selected.historyOnly || selected.plannedDates?.length) && today()>date(selected.dueDate) ? date(selected.dueDate) : today()}
                          required
                        />,
                      )}
                      {field(
                        "Actual hours",
                        <input
                          name="hours"
                          type="number"
                          min="0"
                          max="24"
                          step=".25"
                          required
                        />,
                      )}
                    </div>
                    {field("Work notes", <textarea name="notes" rows={2} />)}
                    <div className="pm-actions">
                      <button className="pm-primary" disabled={busy}>
                        Save hours
                      </button>
                      <Link to="/timesheets?view=mine">Open timesheet</Link>
                    </div>
                  </form>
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
                      {h.action} · {h.userId?.name} ·{" "}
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
