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
      const {data} = await axios.post(endpoint+'apply',{confirm:true,revision:plan.revision});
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
          <h2 id="project-dialog-title">{plan?.applied ? 'Megvica setup complete' : 'Preview Megvica assignments'}</h2>
          <button disabled={busy} onClick={close} aria-label="Close">×</button>
        </header>
        <div className="pm-form-body" aria-busy={busy}>
          {error && <p role="alert" className="pm-alert">{error}</p>}
          {busy && <p role="status">{plan ? 'Saving assignments…' : 'Checking team and calendar…'}</p>}
          {plan && <>
            <strong>{plan.company} · Manager · {plan.owner}</strong>
            {plan.applied && <p className="pm-success" role="status">Imported on {new Date(plan.at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST. This setup runs once. Existing work is preserved.</p>}
            <h3>Megvica Website Revamp · 12–22 Dec 2026</h3>
            <p>{plan.websiteTasks} completed tasks · {plan.sheets} weekly sheets · {plan.rows} daily entries with logged and billed hours</p>
            <p>Hours are estimates entered after the work. Weeks before 21 Dec wait for manager approval. The 21 Dec week stays in draft so interns can add CRM time. Existing weeks with real entries are skipped.</p>
            <h3>Worklane CRM · 23 Dec 2026 – {shortDate(plan.days.at(-1))} 2027</h3>
            <p>{plan.crmTasks} tasks · 20 working days · 4 phases per intern. Each 40 h estimate is for planning only. Interns enter their own time.</p>
            <details><summary>Check planned dates</summary>
              <p>Company working days, excluding recorded company and Pune holidays. Optional holidays are personal.</p>
              {[0,1,2,3].map(i=><p key={i}><b>Phase {i+1}</b> · {plan.days.slice(i*5,i*5+5).map(shortDate).join(', ')}</p>)}
            </details>
            {!!plan.expired.length && <p className="pm-alert">Initial access had expired at preview for {plan.expired.join(', ')}. Ask HR to check sign-in separately. The import leaves passwords unchanged.</p>}
            {!!plan.preserved.length && <details open><summary>Existing weeks preserved ({plan.preserved.length})</summary>
              <p>Submitted or approved weeks stay locked. Check any week starting 21 Dec before logging CRM hours.</p>
              {plan.preserved.map(s=><p key={s}>{s}</p>)}
            </details>}
            {!!plan.skipped.length && <details><summary>Dates excluded for leave or holidays ({plan.skipped.length})</summary>
              {plan.skipped.map(s=><p key={s}>{s}</p>)}
            </details>}
            {plan.team?.map(person=><details key={person.branch}>
              <summary>{person.name} · {person.track}<small>{person.area}</small></summary>
              <p>{person.branch} · Works with {person.partner}</p>
              <strong>Website · {person.previous}</strong>
              <p>{person.scope.join(' / ')}</p>
              {person.prompts.map(d=><p key={d.date}>{shortDate(d.date)} · {d.note}</p>)}
              {person.tasks.map(t=><div className="mv-brief" key={t.start}>
                <strong>{t.title}</strong><p>{t.description}</p>
              </div>)}
            </details>)}
            {!plan.applied && <label className="mv-confirm">
              <input type="checkbox" disabled={busy} checked={checked} onChange={e=>confirm(e.target.checked)}/>
              <span>I checked the team and dates. Add two projects, 35 tasks and the timesheets shown above. Keep all accounts, attendance and existing weeks unchanged.</span>
            </label>}
          </>}
        </div>
        <footer>
          <button disabled={busy} onClick={close}>{plan?.applied ? 'Done' : 'Cancel'}</button>
          {error ? <button disabled={busy} onClick={preview}>Reload preview</button> :
            plan && !plan.applied && <button className="pm-primary" disabled={!checked || busy} onClick={apply}>Import once</button>}
        </footer>
      </section>
    </Dialog>}
  </>;
}
