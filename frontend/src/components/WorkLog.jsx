import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import { apiBase } from "../api";
import ProjectDialog from "./ProjectDialog";

const api = apiBase + "/api/projects";
const message = (e) => e.response?.data?.message || "Unable to complete request.";
const localDay = () => new Date().toLocaleDateString("en-CA");

// One window for both cases: pick an assigned task, or write your own.
export function LogHours({ start, data, employeeId, close, done }) {
  const projects = data.projects.filter((p) => !p.archived && p.status !== "Completed" &&
    p.memberIds.some((m) => m?._id === employeeId));
  const tasks = data.tasks.filter((t) => !t.archived && (t.assigneeId?._id || t.assigneeId) === employeeId &&
    data.projects.some((p) => p._id === t.projectId && !p.archived));
  const [taskId, setTask] = useState(start.isNew || !tasks.length ? "new" : start.taskId || "");
  const [projectId, setProject] = useState(projects[0]?._id || "");
  const [title, setTitle] = useState("");
  const [day, setDay] = useState(localDay());
  const [hours, setHours] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState("");
  const isNew = taskId === "new";
  // A project manager adding their own task needs assignee and dates; the server ignores them for members.
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      let target = created || taskId;
      if (target === "new") {
        const p = projects.find((x) => x._id === projectId);
        const { data: task } = await axios.post(api + "/" + projectId + "/tasks", {
          title, assigneeId: employeeId, startDate: p.startDate.slice(0, 10), dueDate: p.dueDate.slice(0, 10),
        });
        target = task._id;
        setCreated(target); // a retry must not create the task twice
      }
      if (hours !== "") await axios.put(api + "/tasks/" + target + "/worklog", { date: day, hours, notes });
      await done(hours !== "" ? "Hours saved to your timesheet" : "Task added");
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }
  return (
    <ProjectDialog close={close} preventClose={busy}>
      <form className="pm-modal" onSubmit={save}>
        <header>
          <h2 id="project-dialog-title">{start.isNew ? "Add my task" : "Log hours"}</h2>
          <button type="button" onClick={close} aria-label="Close">×</button>
        </header>
        <div className="pm-form-body">
          {error && <p className="pm-alert" role="alert">{error}{created && " Your task was added; only the hours are pending."}</p>}
          <label className="pm-field"><span>Task</span>
            <select required value={taskId} disabled={!!created} onChange={(e) => setTask(e.target.value)}>
              <option value="">Choose a task</option>
              {tasks.map((t) => <option key={t._id} value={t._id}>{t.title} ({data.projects.find((p) => p._id === t.projectId)?.name})</option>)}
              <option value="new">+ My task is not listed</option>
            </select>
          </label>
          {isNew && !projects.length && <p>You are not on an active project yet. Ask your manager to add you, or use your <Link to="/timesheets?view=mine">timesheet</Link>.</p>}
          {isNew && projects.length > 0 && (
            <>
              <label className="pm-field"><span>Project</span>
                <select value={projectId} disabled={!!created} onChange={(e) => setProject(e.target.value)}>
                  {projects.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                </select>
              </label>
              <label className="pm-field"><span>What are you working on?</span>
                <input required maxLength={160} value={title} disabled={!!created} onChange={(e) => setTitle(e.target.value)} />
              </label>
            </>
          )}
          <div className="pm-form-grid">
            <label className="pm-field"><span>Date</span>
              <input type="date" required max={localDay()} value={day} onChange={(e) => setDay(e.target.value)} />
            </label>
            <label className="pm-field"><span>{start.isNew ? "Hours (optional)" : "Hours"}</span>
              <input type="number" min="0" max="24" step=".25" required={!start.isNew} value={hours} onChange={(e) => setHours(e.target.value)} />
            </label>
          </div>
          <div className="pm-quick" aria-label="Quick hours">
            {[1, 2, 4, 8].map((n) => <button type="button" key={n} aria-pressed={Number(hours) === n} onClick={() => setHours(String(n))}>{n}h</button>)}
          </div>
          <label className="pm-field"><span>Notes (optional)</span>
            <textarea rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <p>Saving again for the same task and date replaces the earlier hours. Submit the week from your timesheet.</p>
        </div>
        <footer>
          <button type="button" onClick={close}>Cancel</button>
          <button className="pm-primary" disabled={busy || (isNew && !projects.length)}>{hours === "" && start.isNew ? "Add task" : "Save hours"}</button>
        </footer>
      </form>
    </ProjectDialog>
  );
}

const mark = (r) => r.billedHours == null ? "" : r.billedHours === 0 ? "no" : r.billedHours >= r.hours ? "yes" : "part";

export function BillingPanel({ projectId }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => axios.get(api + "/" + projectId + "/hours").then((r) => setRows(r.data)).catch((e) => setError(message(e))), [projectId]);
  useEffect(() => { load(); }, [load]);
  async function choose(r, value) {
    setBusy(true);
    setError("");
    try {
      await axios.patch(api + "/" + projectId + "/hours", { sheetId: r.sheetId, taskId: r.taskId, day: r.day, billable: value === "" ? null : value === "yes" });
      await load();
    } catch (e) {
      setError(message(e));
    }
    setBusy(false);
  }
  if (!rows) return <p role="status">{error || "Loading hours…"}</p>;
  if (!rows.length) return <p>No hours logged on this project yet.</p>;
  const total = (f) => rows.reduce((s, r) => s + f(r), 0).toFixed(2);
  return (
    <div className="pm-table pm-list">
      {error && <p className="pm-alert" role="alert">{error}</p>}
      <p>Total {total((r) => r.hours)}h, billable {total((r) => r.billedHours || 0)}h, not decided {total((r) => (r.billedHours == null ? r.hours : 0))}h</p>
      <table>
        <thead><tr><th>Date</th><th>Employee</th><th>Task</th><th>Hours</th><th>Timesheet</th><th>Billing</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.sheetId + r.taskId + r.day}>
              <td data-label="Date">{r.date}</td>
              <td data-label="Employee">{r.name}</td>
              <td data-label="Task" title={r.notes}>{r.task}</td>
              <td data-label="Hours">{r.hours}</td>
              <td data-label="Timesheet">{r.status === "Draft" ? "Not submitted" : r.status}</td>
              <td data-label="Billing">
                <select aria-label={"Billing for " + r.name + " on " + r.date} value={mark(r)}
                  disabled={busy || r.own || !["Pending", "Approved"].includes(r.status)} onChange={(e) => choose(r, e.target.value)}>
                  <option value="">Not decided</option>
                  <option value="yes">Billable</option>
                  <option value="no">Not billable</option>
                  {mark(r) === "part" && <option value="part" disabled>{r.billedHours}h billable</option>}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
