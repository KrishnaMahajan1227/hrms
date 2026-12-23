const {createHash} = require('node:crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const Employee = require('../models/Employee');
const Company = require('../models/Company');
const Holiday = require('../models/Holiday');
const Leave = require('../models/Leave');
const Request = require('../models/WorkRequest');
const Project = require('../models/Project');
const Task = require('../models/ProjectTask');
const Sheet = require('../models/Timesheet');
const Audit = require('../models/AuditLog');
const {fail,dayStart} = require('../utils/workforce');
const {weekOf,same} = require('../utils/projectRules');
const {resolveWeeklyOffs} = require('../utils/weeklyOff');
const {websiteHours} = require('./megvicaHours');
const {start,website,crm,websiteDays,assignments,milestones} = require('./megvicaPlan');

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const email = key => key+'@megvica.com';
const eligible = u => (u.role==='Manager' && u.email===email('krishna')) ||
                      (u.role==='Admin' && u.email===email('meghna'));
const noon = day => new Date(day+'T12:00:00Z');
const ymd = date => [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
// A stable audit record is also the per-tenant import lock. The native _id
// index serializes two concurrent confirmations even across server instances.
const lockId = tenant => new mongoose.Types.ObjectId(digest(['megvica-dec-2026',tenant]).slice(0,24));
const receipt = async (tenantId,session) => {
  const log = await Audit.findOne({tenantId,_id:lockId(tenantId),action:'imported Megvica projects'}).session(session).lean();
  if (!log) return log;
  // Deleting both imported projects allows the plan to be imported again.
  const {websiteId,crmId} = log.details;
  if (!await Project.exists({tenantId,_id:{$in:[websiteId,crmId]}}).session(session)) return null;
  return {applied:true,at:log.createdAt,...log.details};
};

async function roster(u,session) {
  const tenantId = u.tenantId;
  const company = await Company.findOne({tenantId,status:'Active'}).select('name weeklyOffs').session(session).lean();
  if (!company || !/^megvica\b/i.test(company.name.trim())) fail(403,'Open the active Megvica company.');
  const keys = ['krishna','meghna',...assignments.map(a=>a.key)];
  const users = await User.find({tenantId,email:{$in:keys.map(email)},disabled:{$ne:true}})
    .select('email role name employeeId activationExpires').session(session).lean();
  const byKey = Object.fromEntries(keys.map(key=>[key,users.find(a=>a.email===email(key))]));
  const manager = byKey.krishna;
  if (manager?.role!=='Manager'||byKey.meghna?.role!=='Admin'||
      !same(u._id,(u.role==='Manager'?manager:byKey.meghna)._id))
    fail(409,'Check the active Megvica manager and administrator accounts in the directory.');
  const people = await Employee.find({tenantId,userId:{$in:users.map(a=>a._id)}})
    .select('name userId managerUserId email location').session(session).lean();
  const issues = [], expired = [], members = [];
  for (const key of ['krishna',...assignments.map(a=>a.key)]) {
    const user = byKey[key];
    const matches = people.filter(p=>same(p.userId,user?._id));
    const person = matches[0];
    if (!user || matches.length!==1 || person.email.trim().toLowerCase()!==email(key)
         || (user.employeeId && !same(user.employeeId,person._id))
         || (key!=='krishna' && (user.role!=='Employee' || !same(person.managerUserId,manager._id)
             || person.location.trim().toLowerCase()!=='pune'))) {
      issues.push(key);
      continue;
    }
    if (user.activationExpires && user.activationExpires<=new Date()) expired.push(person.name);
    if (key!=='krishna') members.push(person);
  }
  if (issues.length) fail(409,'Check active accounts and linked employee records for '+issues.join(', ')+'. All seven employees must be in Pune and report to Krishna. Nothing was added.');
  return {company:company.name,weeklyOffs:resolveWeeklyOffs(company),manager,members,expired};
}

async function plan(u,session) {
  const tenantId = u.tenantId;
  const {company,weeklyOffs,manager,members,expired} = await roster(u,session);
  const names = await Project.find({tenantId}).select('name').session(session).lean();
  const conflicts = names.filter(p=>/^(?:megvicawebsite(?:revamp|redesign)?|worklane(?:crm)?(?:v1)?)$/.test(p.name.toLowerCase().replace(/[^a-z0-9]/g,'')));
  if (conflicts.length) fail(409,'An existing project matches this plan ('+conflicts.map(p=>p.name).join(', ')+'). Review it in Projects. No records were changed.');
  const first = dayStart(websiteDays[0]), until = dayStart(start);
  const holidays = await Holiday.find({tenantId,isOptional:{$ne:true},date:{$gte:first,$lt:dayStart('2027-04-01')}})
    .select('date location').session(session).lean();
  const closed = new Set(holidays.filter(h=>!h.location || h.location.trim().toLowerCase()==='pune').map(h=>ymd(h.date)));
  const days = [];
  for (const d=dayStart(start); days.length<20 && ymd(d)<'2027-04-01'; d.setDate(d.getDate()+1)) {
    if (!weeklyOffs.includes(d.getDay()) && !closed.has(ymd(d))) days.push(ymd(d));
  }
  if (days.length!==20) fail(409,'Check the Pune holiday calendar before scheduling the CRM.');
  const memberIds = members.map(p=>p._id);
  const scope = {tenantId,employeeId:{$in:memberIds}};
  const off = await Leave.find({...scope,status:'Manager_Approved',isHalfDay:{$ne:true},leaveType:{$nin:['wfh','on-duty']},
    startDate:{$lt:until},endDate:{$gte:first}}).select('employeeId startDate endDate').session(session).lean();
  const optional = await Request.find({...scope,kind:'Optional holiday',status:'Approved',date:{$gte:first,$lt:until}})
    .select('employeeId date').session(session).lean();
  // Skip entire existing weeks, even Draft or Rejected ones, without updating their revisions.
  const existing = await Sheet.find({...scope,weekStart:{$gte:weekOf(websiteDays[0]).weekStart,$lt:until}})
    .select('employeeId weekStart status totalHours entries.notes').session(session).lean();
  // An untouched zero-hour draft from an earlier import is safe to refill.
  const blank = s => s.status==='Draft' && !s.totalHours && s.entries.length && s.entries.every(e=>e.notes?.startsWith('Suggested • '));
  const stale = existing.filter(blank);
  const preserved = [], skipped = [];
  let rows=0, sheets=0;
  const team = assignments.map((a,i)=>{
    const person = members[i], employeeId = person._id;
    const weeks = new Map(), prompts = [];
    for (const [idx,date] of websiteDays.entries()) {
      const {weekStart,day} = weekOf(date);
      const monday = ymd(weekStart);
      const saved = existing.find(s=>!blank(s)&&same(s.employeeId,employeeId)&&ymd(s.weekStart)===monday);
      if (saved) {
        const label=person.name+' • '+monday+' • '+saved.status;
        if (!preserved.includes(label)) preserved.push(label);
        continue;
      }
      if (closed.has(date) || off.some(l=>same(l.employeeId,employeeId)&&ymd(l.startDate)<=date&&ymd(l.endDate)>=date)
          || optional.some(r=>same(r.employeeId,employeeId)&&ymd(r.date)===date)) {
        skipped.push(person.name+' • '+date);
        continue;
      }
      if (!weeks.has(monday)) weeks.set(monday,{weekStart,entries:[]});
      weeks.get(monday).entries.push({day,...websiteHours(i,idx),notes:'Estimated • '+a.notes[idx]});
      prompts.push({date,note:a.notes[idx]});
      rows++;
    }
    sheets+=weeks.size;
    return {employeeId,name:person.name,track:a.track,branch:'feature/'+a.branch,area:a.area,partner:a.partner,
      previous:a.previous,scope:a.notes,prompts,weeks:[...weeks.values()],tasks:milestones(a,days)};
  });
  const summary = {company,owner:manager.name,projects:2,websiteTasks:team.length,crmTasks:team.length*4,
    sheets,rows,preserved,skipped,expired,days,weeklyOffs};
  const revision=digest(['dec-2026-v2',tenantId,u._id,manager._id,summary,team]);
  const view = {applied:false,revision,...summary,team:team.map(({name,track,branch,area,partner,previous,scope,prompts,tasks})=>
    ({name,track,branch,area,partner,previous,scope,prompts,tasks}))};
  return {view,summary,team,memberIds,stale:stale.map(s=>s._id),ownerUserId:manager._id};
}

async function apply(u,revision,session) {
  const tenantId = u.tenantId;
  const saved = await receipt(tenantId,session);
  if (saved) return saved;
  const {view,summary,team,memberIds,stale,ownerUserId} = await plan(u,session);
  if (!revision || view.revision!==revision) fail(409,'The team, calendar or timesheets changed. Preview again before importing.');
  const common = {tenantId,memberIds,ownerUserId};
  const history = new Project({...common,name:website,status:'Completed',startDate:noon(websiteDays[0]),dueDate:noon(websiteDays.at(-1)),
    description:'Website work completed 12–22 Dec 2026. Daily hours are estimates entered after the work.'});
  const active = new Project({...common,name:crm,startDate:noon(start),dueDate:noon(summary.days.at(-1)),priority:'High',
    description:'Worklane V6 • 3 frontend and 4 backend interns. Open each task for the dated plan. Update progress and record actual hours in My timesheet.'});
  const tasks = [], drafts = [];
  for (const person of team) {
    const identity = {tenantId,createdBy:u._id,assigneeId:person.employeeId};
    const past = new Task({...identity,projectId:history._id,title:person.previous,historyOnly:true,
      description:'Website scope, completed. Daily hours are estimates entered after the work.\n'+
        person.scope.map(item=>'• '+item).join('\n'),
      status:'Completed',progress:100,startDate:history.startDate,dueDate:history.dueDate});
    tasks.push(past);
    for (const [n,m] of person.tasks.entries()) tasks.push(new Task({...identity,projectId:active._id,title:m.title,description:m.description,
      plannedDates:m.plannedDates,status:n?'To Do':'In Progress',estimatedHours:m.estimatedHours,startDate:noon(m.start),dueDate:noon(m.end)}));
    // The week of 21 Dec also holds CRM days, so it stays Draft. Earlier weeks await approval.
    for (const week of person.weeks) drafts.push({
      tenantId,employeeId:person.employeeId,weekStart:week.weekStart,
      status:week.weekStart<weekOf(start).weekStart?'Pending':'Draft',
      totalHours:week.entries.reduce((sum,e)=>sum+e.hours,0),
      entries:week.entries.map(e=>({...e,project:history.name,projectId:history._id,task:past.title,taskId:past._id}))
    });
  }
  const earlier = await Audit.findOne({tenantId,_id:lockId(tenantId)}).session(session).lean();
  if (earlier) {
    await Audit.deleteOne({tenantId,_id:earlier._id},{session});
    await new Audit({tenantId,userId:earlier.userId,action:'replaced Megvica import record',details:earlier.details}).save({session});
  }
  const details = {...summary,websiteId:history._id,crmId:active._id};
  const log = new Audit({_id:lockId(tenantId),tenantId,userId:u._id,action:'imported Megvica projects',details});
  await log.save({session});
  if (stale.length) await Sheet.deleteMany({tenantId,_id:{$in:stale}},{session});
  await Project.insertMany([history,active],{session});
  await Task.insertMany(tasks,{session});
  if (drafts.length) await Sheet.insertMany(drafts,{session});
  await Audit.insertMany(tasks.map(t=>({tenantId,userId:u._id,action:'assigned project task',
    details:{taskId:t._id,projectId:t.projectId,assigneeId:t.assigneeId,importId:log._id}})),{session});
  return {applied:true,at:log.createdAt,...details};
}

function attach(router,leaders) {
  const allow = (req,res,next) => {
    if (!eligible(req.user)) fail(403,'Only the designated Megvica company administrator or manager can import this plan.');
    next();
  };
  router.get('/megvica/preview',leaders,allow,async(req,res)=>{
    const saved = await receipt(req.user.tenantId,null);
    res.json(saved || (await plan(req.user,null)).view);
  });
  router.post('/megvica/apply',leaders,allow,async(req,res)=>{
    if (req.body?.confirm!==true || typeof req.body?.revision!=='string') fail(400,'Preview and confirm the assignment plan first.');
    try {
      res.json(await mongoose.connection.transaction(session=>apply(req.user,req.body.revision,session)));
    } catch(error) {
      if (error.code!==11000) throw error;
      const saved=await receipt(req.user.tenantId,null);
      if (saved) return res.json(saved);
      fail(409,'A record changed during setup. Preview again. The import was rolled back.');
    }
  });
}
module.exports = {eligible,attach};
