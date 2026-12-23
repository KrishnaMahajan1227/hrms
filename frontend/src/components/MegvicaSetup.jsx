import Dialog from './ProjectDialog';
import {useState} from 'react';
import axios from 'axios';
import {apiBase} from '../api';

const endpoint = apiBase + '/api/projects/megvica/';
const shortDate = value => new Date(value+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'});

export default function MegvicaSetup({onApplied, disabled}) {
  const [open,show] = useState(false);
  const [plan,load] = useState(null);
  const [busy,working] = useState(false);
  const [error,report] = useState('');
  const [checked,confirm] = useState(false);
  const updating = !!plan?.updating;
  const canSave = plan && !plan.applied && (!updating || plan.updateCount>0);
  const close = () => { if(!busy) show(false); };
  async function preview() {
    show(true);
    load(null);
    report('');
    working(true);
    confirm(false);
    try {
      const {data} = await axios.get(endpoint+'preview',{fresh:true});
      load(data);
    } catch (e) {
      report(e.response?.data?.message || 'Could not load the preview. Check your connection and retry.');
    } finally { working(false); }
  }
  async function apply() {
    if (!checked || !plan?.revision || busy) return;
    working(true);
    report('');
    try {
      const {data} = await axios.post(endpoint+'apply',{confirm:true,revision:plan.revision,update:updating});
      load(data);
      await onApplied(data.crmId);
    } catch (e) {
      report(e.response?.data?.message || 'Could not confirm the result. Preview again to see whether the import finished.');
    } finally { working(false); }
  }
  return <>
    <button disabled={disabled || busy} onClick={preview}>Megvica setup</button>
    {open && <Dialog close={close} preventClose={busy}>
      <section className="pm-modal mv-setup">
        <header>
          <h2 id="project-dialog-title">{plan?.applied ? 'Megvica setup receipt' : updating ? 'Review Worklane update' : 'Preview Megvica assignments'}</h2>
          <button disabled={busy} onClick={close} aria-label="Close">×</button>
        </header>
        <div className="pm-form-body" aria-busy={busy}>
          {error && <p role="alert" className="pm-alert">{error}</p>}
          {busy && <p role="status">{plan ? 'Saving assignments…' : 'Checking team and calendar…'}</p>}
          {plan && <>
            <strong>{plan.company} · Manager · {plan.owner}</strong>
            {plan.notice && <p className="pm-alert">{plan.notice}</p>}
            {plan.applied && !plan.notice && <p className="pm-success" role="status">
              Worklane V7 · {plan.updatedPlanAt ? plan.updateCount+' tasks updated' : 'Setup completed'} on {new Date(plan.updatedPlanAt || plan.at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST.
              {' '}The original schedule is shown below. Check Projects for later edits.
            </p>}
            {updating && <>
              <h3>Update {plan.updateCount} of {plan.crmTasks} CRM tasks</h3>
              <p>Sujal takes leads and sales. Kartik takes projects and tasks. Each person keeps their own phase records, progress, comments and recorded hours. Review any earlier progress against the new scope.</p>
              <p>Only the listed task instructions and standard project description will change. No new projects, tasks or timesheets will be created.</p>
            </>}
            {!!plan.kept?.length && <details open><summary>Unchanged · review separately ({plan.kept.length})</summary>
              {plan.kept.map(line=><p key={line}>{line}</p>)}
            </details>}
            {!updating && !plan.updatedPlanAt && !plan.notice && <>
              <h3>Megvica Website Revamp · 12–22 Dec 2026</h3>
              <p>{plan.websiteTasks} completed tasks · {plan.sheets} weekly sheets · {plan.rows} estimated entries.</p>
              <p>Logged and billed hours are estimates. Verify them before approval. Earlier weeks are pending and the week of 21 Dec stays in draft. Existing weeks with real entries are preserved.</p>
            </>}
            {!plan.notice && <>
            <h3>Worklane CRM · 23 Dec 2026 – {shortDate(plan.days.at(-1))} {plan.days.at(-1).slice(0,4)}</h3>
            <p>{plan.crmTasks} planned tasks · 20 working days · 4 phases per intern. The 40 h phase estimate is for planning. Log actual hours separately.</p>
            <p>Handbook V7 · Page 16 lists branches. Pages 61–68 give each intern’s daily plan.</p>
            <details><summary>Check planned dates</summary>
              <p>Company working days, excluding recorded company and Pune holidays. Optional holidays are personal.</p>
              {[0,1,2,3].map(i=><p key={i}><b>Phase {i+1}</b> · {plan.days.slice(i*5,i*5+5).map(shortDate).join(', ')}</p>)}
            </details>
            </>}
            {!!plan.expired?.length && <p className="pm-alert">Initial access had expired at preview for {plan.expired.join(', ')}. Ask HR to check sign-in separately. The import leaves passwords unchanged.</p>}
            {!updating && !plan.updatedPlanAt && !!plan.preserved?.length && <details open><summary>Existing weeks preserved ({plan.preserved.length})</summary>
              <p>Submitted or approved weeks stay locked. Check any week starting 21 Dec before logging CRM hours.</p>
              {plan.preserved.map(s=><p key={s}>{s}</p>)}
            </details>}
            {!updating && !plan.updatedPlanAt && !!plan.skipped?.length && <details><summary>Dates excluded for leave or holidays ({plan.skipped.length})</summary>
              {plan.skipped.map(s=><p key={s}>{s}</p>)}
            </details>}
            {plan.team?.map(person=><details key={person.branch}>
              <summary>{person.name} · {person.track}<small>{person.area}</small></summary>
              <p>{person.branch} · Works with {person.partner}</p>
              {!updating && <><strong>Website · {person.previous}</strong>
              <p>{person.scope.join(' / ')}</p>
              {person.prompts.map(d=><p key={d.date}>{shortDate(d.date)} · {d.note}{d.hours!=null && <> · {d.hours} h logged · {d.billedHours} h billed</>}</p>)}</>}
              {person.tasks.map(t=><div className="mv-brief" key={t.start}>
                {updating && <p>Previous · {t.oldTitle} · {t.status} · {t.progress}%</p>}
                <strong>{t.title}</strong><p>{t.description}</p>
              </div>)}
            </details>)}
            {canSave && <label className="mv-confirm">
              <input type="checkbox" disabled={busy} checked={checked} onChange={e=>confirm(e.target.checked)}/>
              <span>{updating ? 'I reviewed the changes and exceptions. Update these open CRM tasks in place and preserve the work history.' : 'I checked the team, dates and estimated website hours. Add two projects, 35 tasks and the timesheets shown above.'}</span>
            </label>}
          </>}
        </div>
        <footer>
          <button disabled={busy} onClick={close}>{plan?.applied ? 'Done' : 'Cancel'}</button>
          {error ? <button disabled={busy} onClick={preview}>Reload preview</button> :
            canSave && <button className="pm-primary" disabled={!checked || busy} onClick={apply}>{updating ? 'Update assignments' : 'Import once'}</button>}
        </footer>
      </section>
    </Dialog>}
  </>;
}
