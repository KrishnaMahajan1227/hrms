// CRM assignment order is independent of historical website timesheets.
const roster = require('./worklaneV7.json');
const history = require('./megvicaWebsite.json');
const websiteDays = ['12','14','15','16','17','18','21','22'].map(d => '2026-12-' + d);
const start = '2026-12-23';
const website = 'Megvica Website Revamp';
const crm = 'Worklane CRM';
const edition = 7;
const projectText = 'Worklane V7 • 3 frontend and 4 backend interns. See the handbook on page 61 for your daily plan. Open each task for dates. Record actual hours in Timesheets.';
const phases = ['Setup and first read', 'Core workflow', 'Integration and permissions', 'Testing and demo'];
const assignments = roster.map(a=>{
  const others=a.partnerIds.map(id=>roster.find(p=>p.number===id).name);
  const partner = others.length===1 ? others[0] : others.slice(0,-1).join(', ')+' and '+others.at(-1);
  return {...a,...history[a.key],partner};
});

function milestones(a, days) {
  if(days.length!==20 || a.days.length!==20) throw new Error('Worklane requires 20 working days.');
  return phases.map((phase,i)=>{
    const offset=i*5;
    const dates=days.slice(offset,offset+5);
    return {
      title:a.track+' '+(i+1)+'/4 · '+a.area+' · '+phase,
      description:[
        'Worklane V7 • '+a.name+' • Intern '+a.number+' • feature/'+a.branch,
        'Work with '+a.partner+'. See pages '+a.pages+' and daily plan p. '+a.dayPage+'.',
        'Screen IDs '+a.screens+' • Study reference only '+a.study,
        a.connection,
        'Use fictional records. Follow docs/API-Contract.md. Report results and blockers to Krishna.',
        '',
        ...dates.map((date,j)=>date+'  ·  Day '+(offset+j+1)+'  ·  '+a.days[offset+j]),
        '',
        'Phase goal • '+a.outcomes[i]
      ].join('\n'),
      start:dates[0],end:dates[4],plannedDates:dates,estimatedHours:40
    };
  });
}
module.exports = {start, website, crm, websiteDays, assignments, phases, milestones, edition, projectText};
