const statuses=['To Do','In Progress','On Hold','In Review','Completed'];
const priorities=['Low','Medium','High','Urgent'];
const same=(a,b)=>a!=null&&b!=null&&String(a)===String(b);
// Admins and delivery managers run every company project; other managers run their own.
const managesAll=actor=>actor.role==='Admin'||(actor.role==='Manager'&&actor.duty==='Delivery manager');
const canManage=(actor,project)=>managesAll(actor)||(actor.role==='Manager'&&same(project.ownerUserId,actor._id));
const canWork=(actor,task)=>same(actor.employeeId,task.assigneeId);
// Rows saved as "Lunch Break" before breaks had their own flag are breaks too.
const isBreakRow=row=>Boolean(row.isBreak)||(!row.taskId&&/^\s*(lunch|short|tea)[\s-]*break\s*$/i.test(row.task||''));
function weekOf(date){
 const parts=String(date).match(/^(\d{4})-(\d{2})-(\d{2})$/);
 if(!parts)throw Object.assign(new Error('Choose a valid work date'),{status:400});
 const d=new Date(+parts[1],+parts[2]-1,+parts[3],12);
 if(d.getFullYear()!==+parts[1]||d.getMonth()!==+parts[2]-1||d.getDate()!==+parts[3])throw Object.assign(new Error('Choose a valid work date'),{status:400});
 const day=(d.getDay()+6)%7;d.setDate(d.getDate()-day);d.setHours(0,0,0,0);return {weekStart:d,day};
}
function validateEntries(entries){
 const days=Array(7).fill(0),keys=new Set();
 for(const row of entries){
   if(!Number.isInteger(Number(row.day))||row.day<0||row.day>6||!Number.isFinite(Number(row.hours))||row.hours<0||row.hours>24)throw Object.assign(new Error('Invalid hours or day'),{status:400});
   if(!isBreakRow(row))days[Number(row.day)]+=Number(row.hours);
   if(row.taskId){const key=row.day+':'+row.taskId+':'+(row.start||'');if(keys.has(key))throw Object.assign(new Error('Log each task only once per day and start time'),{status:400});keys.add(key);}
 }
 if(days.some(n=>n>24))throw Object.assign(new Error('Daily hours cannot exceed 24'),{status:400});
 return days.reduce((a,b)=>a+b,0);
}
function upsertTaskEntry(entries, entry){
 const next=entries.map(x=>({...x}));const i=next.findIndex(x=>Number(x.day)===entry.day&&same(x.taskId,entry.taskId)&&x.start===entry.start);
 // A manager's billing mark survives only while the hours stay the same.
 if(i>=0)next[i]=next[i].billedHours!=null&&next[i].hours===entry.hours?{...entry,billedHours:next[i].billedHours}:entry;else next.push(entry);
 if(next.length>100)throw Object.assign(new Error('Maximum 100 entries per week'),{status:400});
 return {entries:next,totalHours:validateEntries(next)};
}
async function requireReassignment(tenantId,employeeId,userId,nextRole,disabled,session){
 const filter={tenantId,archived:false};
 if((disabled||!['Admin','Manager'].includes(nextRole))&&await require('../models/Project').exists({...filter,ownerUserId:userId}).session(session))throw Object.assign(new Error('Transfer active projects to another manager first'),{status:409});
 if(disabled&&await require('../models/ProjectTask').exists({...filter,assigneeId:employeeId,status:{$ne:'Completed'}}).session(session))throw Object.assign(new Error('Reassign open project tasks before disabling the employee'),{status:409});
}
module.exports={requireReassignment,statuses,priorities,same,isBreakRow,managesAll,canManage,canWork,weekOf,validateEntries,upsertTaskEntry};
