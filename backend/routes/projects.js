const router=require('express').Router();
const mongoose=require('mongoose');
const Project=require('../models/Project');
const Task=require('../models/ProjectTask');
const Employee=require('../models/Employee');
const User=require('../models/User');
const Sheet=require('../models/Timesheet');
const Audit=require('../models/AuditLog');
const {authMiddleware,roleMiddleware}=require('../middlewares/auth');
const {fail}=require('../utils/workforce');
const {reassignTasks}=require('../utils/reassignTasks');
const {span,changeDay,today}=require('../utils/timesheetDay');
const {loggedHours,statusOf,taskProgress,projectProgress,syncProjects}=require('../utils/progress');
const {statuses,priorities,same,managesAll,canManage,canWork,weekOf,upsertTaskEntry}=require('../utils/projectRules');
const Id=mongoose.Types.ObjectId;
const projectStates=['Planned','Active','On Hold','Completed'];
router.use(authMiddleware,roleMiddleware(['Admin','HR','Manager','Employee']));
const leaders=roleMiddleware(['Admin','Manager']);
const megvica=require('../imports/megvica');
megvica.attach(router,leaders);
const text=(v,n,required=false)=>{if(typeof v!=='string'||v.length>n||(required&&!v.trim()))fail(400,'Enter valid text');return v.trim();};
const date=v=>{if(typeof v!=='string'||!v.match(/^\d{4}-\d{2}-\d{2}$/))fail(400,'Choose valid dates');weekOf(v);return new Date(v+'T12:00:00Z');};
const validId=v=>{if(!mongoose.isValidObjectId(v))fail(400,'Invalid record');return v;};
const pick=(v,options)=>{if(!options.includes(v))fail(400,'Choose a valid option');return v;};
const num=(v,min,max)=>{if(v===''||v===null||!Number.isFinite(Number(v))||Number(v)<min||Number(v)>max)fail(400,'Enter a valid number');return Number(v);};
const audit=(u,action,details,session)=>Audit.create([{tenantId:u.tenantId,userId:u._id,action,details}],{session});
// Deleting work never deletes recorded time. Entries with hours keep their saved project and
// task names; only empty rows in unlocked weeks are cleared.
async function removeTasks(tenantId,tasks,session){
 const ids=new Set(tasks.map(t=>String(t._id)));
 if(!ids.size)return 0;
 const sheets=await Sheet.find({tenantId,'entries.taskId':{$in:[...ids]}}).session(session);
 let hours=0;
 for(const sheet of sheets){
  const linked=e=>e.taskId&&ids.has(String(e.taskId));
  hours+=sheet.entries.reduce((sum,e)=>sum+(linked(e)?e.hours||0:0),0);
  if(!['Draft','Rejected'].includes(sheet.status))continue;
  const keep=sheet.entries.filter(e=>!linked(e)||e.hours>0);
  if(keep.length===sheet.entries.length)continue;
  if(!keep.length&&sheet.status==='Draft')await sheet.deleteOne({session});
  else{sheet.entries=keep;await sheet.save({session});}
 }
 await Task.deleteMany({tenantId,_id:{$in:[...ids]}},{session});
 return hours;
}
const removed=tasks=>tasks.map(t=>({taskId:t._id,title:t.title,assigneeId:t.assigneeId,status:t.status}));
async function roster(u){
 const filter={tenantId:u.tenantId};
 if(u.role==='Manager'&&!managesAll(u)){const projects=await Project.find({tenantId:u.tenantId,ownerUserId:u._id,archived:false}).select('memberIds').lean();filter.$or=[{managerUserId:u._id},{_id:u.employeeId},{_id:{$in:projects.flatMap(p=>p.memberIds)}}];}
 if(!['Admin','Manager'].includes(u.role))filter._id=u.employeeId;
 const people=await Employee.find(filter).select('name department designation userId').populate({path:'userId',select:'role disabled name',match:{tenantId:u.tenantId}}).lean();
 return people.filter(p=>p.userId&&!p.userId.disabled);
}
async function projectFor(u,id){const project=await Project.findOne({_id:validId(id),tenantId:u.tenantId});if(!project)fail(404,'Project not found');return project;}
async function taskFor(u,id){const task=await Task.findOne({_id:validId(id),tenantId:u.tenantId});if(!task)fail(404,'Task not found');const project=await projectFor(u,task.projectId);if(!canManage(u,project)&&!canWork(u,task))fail(403,'Task access denied');return {task,project};}
async function projectInput(u,b,existing){
 const people=await roster(u);
 if(!Array.isArray(b.memberIds)||b.memberIds.length>500)fail(400,'Choose team members');
 const members=[...new Set(b.memberIds.map(v=>String(validId(v))))];
 if(members.some(id=>!people.some(p=>same(p._id,id))&&!existing?.memberIds.some(m=>same(m,id))))fail(400,'Select active members from your team');
 let ownerUserId=existing?.ownerUserId||u._id;
 if(b.ownerUserId&&!same(b.ownerUserId,ownerUserId)){
  validId(b.ownerUserId);
  if(!await User.exists({_id:b.ownerUserId,tenantId:u.tenantId,role:{$in:['Manager','Admin']},disabled:{$ne:true}}))fail(400,'Choose an active project manager');
  ownerUserId=b.ownerUserId;
 }
 const startDate=date(b.startDate),dueDate=date(b.dueDate);if(startDate>dueDate)fail(400,'Deadline must be on or after start date');
 return {client:text(b.client??existing?.client??'',140),status:pick(b.status||existing?.status||'Active',projectStates),name:text(b.name,140,true),description:text(b.description||'',4000),priority:pick(b.priority||'Medium',priorities),startDate,dueDate,ownerUserId,memberIds:members};
}
router.get('/roster',leaders,async(req,res)=>res.json(await roster(req.user)));
// Who a project can be handed to.
router.get('/managers',leaders,async(req,res)=>res.json(await User.find({tenantId:req.user.tenantId,role:{$in:['Manager','Admin']},disabled:{$ne:true}}).select('name role').sort({name:1}).lean()));
router.get('/', async (req,res)=>{
  const u = req.user, base = {tenantId:u.tenantId};
  const companyView = u.role === 'HR' || managesAll(u);
  const filter = {...base};
  if (!companyView) {
    filter.$or = [{ownerUserId:u._id}];
    if (u.employeeId) {
      const assigned = await Task.distinct('projectId',{...base,assigneeId:u.employeeId,archived:false});
      filter.$or.push({memberIds:u.employeeId},{_id:{$in:assigned}});
    }
  }
  const projects = await Project.find(filter)
    .populate({path:'ownerUserId',select:'name',match:base})
    .populate({path:'memberIds',select:'name department designation',match:base})
    .sort({archived:1,updatedAt:-1,_id:-1}).lean();

  // Restrict the database read itself to owned projects and assigned tasks.
  const ids = projects.map(p=>p._id);
  const taskFilter = {...base, projectId:{$in:ids}};
  if (!companyView) {
    const owned = projects.filter(p=>same(p.ownerUserId?._id,u._id)).map(p=>p._id);
    taskFilter.$or = [{projectId:{$in:owned}}];
    if (u.employeeId) taskFilter.$or.push({assigneeId:u.employeeId});
  }
  const visible = ids.length ? await Task.find(taskFilter)
    .populate({path:'assigneeId',select:'name department',match:base}).sort({dueDate:1}).lean() : [];
  // Project progress counts every task of the project, so all viewers see the same figure.
  const all = ids.length ? await Task.find({...base, projectId:{$in:ids}})
    .select('projectId status estimatedHours archived').lean() : [];
  const work = await loggedHours(u.tenantId, all.map(t=>t._id), true);
  // Task progress follows the work. Employee hours always follow the timesheet.
  const teamView = new Set(projects.filter(p => companyView || canManage(u,{ownerUserId:p.ownerUserId?._id})).map(p => String(p._id)));
  const projectHours = new Map();
  const names = new Map(projects.flatMap(p => p.memberIds.filter(Boolean).map(m => [String(m._id),m.name])));
  const missingNames = new Set();
  const byProject = new Map();
  for (const task of all) {
    if (task.archived) continue;
    const key = String(task.projectId);
    const hours = projectHours.get(key) || new Map();
    for (const row of work.get(String(task._id))?.contributors || []) {
      if (!row.hours || (!teamView.has(key) && !same(row.employeeId,u.employeeId))) continue;
      const id = String(row.employeeId);
      if (!names.has(id)) missingNames.add(id);
      hours.set(id,(hours.get(id) || 0) + row.hours);
    }
    projectHours.set(key,hours);
    const rows = byProject.get(key) || [];
    rows.push({status:statusOf(task,work.get(String(task._id))?.hours), estimatedHours:task.estimatedHours,
      progress:taskProgress(task, work.get(String(task._id))?.hours)});
    byProject.set(key,rows);
  }
  if (missingNames.size) {
    const former = await Employee.find({...base,_id:{$in:[...missingNames]}}).select('name').lean();
    for (const e of former) names.set(String(e._id),e.name);
  }
  res.json({
    canImportMegvica:megvica.eligible(u),
    projects:projects.map(p=>{
      const rows = byProject.get(String(p._id)) || [];
      return {...p,canManage:canManage(u,{...p,ownerUserId:p.ownerUserId?._id}),
        loggedByEmployee:[...(projectHours.get(String(p._id)) || [])].map(([employeeId,hours])=>({
          employeeId,name:names.get(employeeId) || 'Former employee',hours
        })),
        taskCount:rows.length,completed:rows.filter(t=>t.status==='Completed').length,progress:projectProgress(rows)};
    }),
    tasks:visible.map(t=>{
      const totals = work.get(String(t._id));
      return {...t,status:statusOf(t,totals?.hours),progress:taskProgress(t,totals?.hours),actualHours:totals?.hours||0,approvedHours:totals?.approvedHours||0};
    })
  });
});
router.get('/my-tasks',async(req,res)=>{
 const u=req.user;if(!u.employeeId)return res.json([]);
 // Every task assigned to this person, with no date window.
 const tasks=await Task.find({tenantId:u.tenantId,assigneeId:u.employeeId,archived:false}).select('title projectId status priority estimatedHours updatedAt').populate({path:'projectId',select:'name archived',match:{tenantId:u.tenantId}}).sort({createdAt:1}).lean();
 const open=tasks.filter(t=>t.projectId&&!t.projectId.archived),work=await loggedHours(u.tenantId,open.map(t=>t._id));
 res.json(open.map(t=>{const hours=work.get(String(t._id))?.hours||0;return {_id:t._id,title:t.title,projectId:t.projectId._id,project:t.projectId.name,status:statusOf(t,hours),priority:t.priority,estimatedHours:t.estimatedHours,updatedAt:t.updatedAt,actualHours:hours,progress:taskProgress(t,hours)};}));
});
router.post('/',leaders,async(req,res)=>{
 const u=req.user,fields=await projectInput(u,req.body);
 const row=await Project.create({tenantId:u.tenantId,...fields});await audit(u,'created project',{projectId:row._id});res.status(201).json(row);
});
router.put('/:id',leaders,async(req,res)=>{
 const u=req.user,current=await projectFor(u,req.params.id);if(!canManage(u,current))fail(403,'Project access denied');
 const fields=await projectInput(u,req.body,current);
 const result=await mongoose.connection.transaction(async session=>{
  const p=await Project.findOne({_id:current._id,tenantId:u.tenantId}).session(session);
  if(!p||!canManage(u,p))fail(409,'Project changed. Reload and try again.');
  const tasks=await Task.find({tenantId:u.tenantId,projectId:p._id,archived:false,status:{$ne:'Completed'}}).session(session);
  if(tasks.some(t=>!fields.memberIds.some(id=>same(id,t.assigneeId))))fail(409,'Reassign open tasks before removing team members');
  if(fields.status==='Completed'&&tasks.length)fail(409,'Complete open tasks before completing the project');
  const before={name:p.name,status:p.status,startDate:p.startDate,dueDate:p.dueDate,ownerUserId:p.ownerUserId};
  Object.assign(p,fields,{autoCompleted:false});if(typeof req.body.archived==='boolean'){if(req.body.archived&&tasks.length)fail(409,'Complete open tasks before archiving');p.archived=req.body.archived;}
  await p.save({session});await audit(u,'updated project',{projectId:p._id,before},session);
  return p;
 });
 res.json(result);
});
router.delete('/:id',leaders,async(req,res)=>{
 const u=req.user;
 const result=await mongoose.connection.transaction(async session=>{
  const p=await Project.findOne({_id:validId(req.params.id),tenantId:u.tenantId}).session(session);
  if(!p)fail(404,'Project not found');
  if(!canManage(u,p))fail(403,'Project access denied');
  const tasks=await Task.find({tenantId:u.tenantId,projectId:p._id}).select('title assigneeId status').session(session).lean();
  const loggedHours=await removeTasks(u.tenantId,tasks,session);
  await p.deleteOne({session});
  await audit(u,'deleted project',{projectId:p._id,name:p.name,tasks:removed(tasks),loggedHours},session);
  return {tasks:tasks.length,loggedHours};
 });
 res.json(result);
});
router.delete('/tasks/:id',leaders,async(req,res)=>{
 const u=req.user;
 const result=await mongoose.connection.transaction(async session=>{
  const task=await Task.findOne({_id:validId(req.params.id),tenantId:u.tenantId}).session(session);
  if(!task)fail(404,'Task not found');
  const project=await Project.findOne({_id:task.projectId,tenantId:u.tenantId}).session(session);
  if(!project||!canManage(u,project))fail(403,'Project access denied');
  if(project.archived)fail(409,'Restore the archived project before deleting its tasks');
  const children=await Task.find({tenantId:u.tenantId,parentId:task._id}).select('title assigneeId status').session(session).lean();
  const tasks=[task,...children];
  const loggedHours=await removeTasks(u.tenantId,tasks,session);
  await syncProjects(u.tenantId,[project._id],session);
  await audit(u,'deleted project task',{projectId:project._id,taskId:task._id,tasks:removed(tasks),loggedHours},session);
  return {tasks:tasks.length,loggedHours};
 });
 res.json(result);
});
async function taskInput(u,b,p,existing){
 const assigneeId=validId(b.assigneeId);
 if(!p.memberIds.some(id=>same(id,assigneeId))||!(await roster(u)).some(e=>same(e._id,assigneeId)))fail(400,'Choose an active project team member');
 let parentId=b.parentId?validId(b.parentId):null;
 if(parentId){
  if(same(parentId,existing?._id))fail(400,'Task cannot be its own parent');
  const parent=await Task.findOne({_id:parentId,tenantId:u.tenantId,projectId:p._id,parentId:null,archived:false});if(!parent)fail(400,'Choose a top-level task');
  if(existing&&await Task.exists({tenantId:u.tenantId,parentId:existing._id}))fail(400,'A parent task cannot become a subtask');
 }
 return {title:text(b.title,160,true),description:text(b.description||'',4000),assigneeId,parentId,priority:pick(b.priority||'Medium',priorities),estimatedHours:num(b.estimatedHours??0,0,10000)};
}
// A team member can add their own task: always assigned to themselves.
function ownTaskInput(u,b,p){
 if(!u.employeeId||!p.memberIds.some(id=>same(id,u.employeeId)))fail(403,'You can add tasks only to projects you belong to');
 if(p.status==='Completed'&&!p.autoCompleted)fail(409,'This project is completed');
 return {title:text(b.title,160,true),description:text(b.description||'',4000),assigneeId:u.employeeId,selfAdded:true};
}
router.post('/:id/tasks',async(req,res)=>{
 const u=req.user,p=await projectFor(u,req.params.id);if(p.archived)fail(403,'Project is not editable');
 const fields=canManage(u,p)?await taskInput(u,req.body,p):ownTaskInput(u,req.body,p);const task=await Task.create({tenantId:u.tenantId,projectId:p._id,createdBy:u._id,...fields});await syncProjects(u.tenantId,[p._id]);await audit(u,'assigned project task',{projectId:p._id,taskId:task._id,assigneeId:task.assigneeId});res.status(201).json(task);
});
router.patch('/tasks/reassign', leaders, async (req,res)=>{
 const result = await mongoose.connection.transaction(session => reassignTasks(req.user, req.body, session));
 res.json(result);
});
router.put('/tasks/:id',leaders,async(req,res)=>{
 const u=req.user,{task,project}=await taskFor(u,req.params.id);
 if(!canManage(u,project)||project.archived||task.archived)fail(403,'Task is not editable');
 const previous=task.assigneeId, fields=await taskInput(u,req.body,project,task);
 if(req.body.previousAssignee!==undefined&&!same(req.body.previousAssignee,previous))
   fail(409,'This task has been reassigned. Reload before editing it.');
 const updated = await mongoose.connection.transaction(async session=>{
   if (!same(previous,fields.assigneeId)) {
     await reassignTasks(u, {tasks:[{taskId:task.id,from:String(previous)}],assigneeId:fields.assigneeId}, session, fields);
     return Task.findOne({_id:task._id,tenantId:u.tenantId}).session(session);
   }
   const saved=await Task.findOneAndUpdate({_id:task._id,tenantId:u.tenantId,assigneeId:previous,archived:false},
     {$set:fields},{new:true,runValidators:true,session});
   if(!saved)fail(409,'This task changed. Reload before editing it.');
   await audit(u,'updated project task',{taskId:task._id,previousAssignee:previous,assigneeId:previous},session);
   return saved;
 });
 res.json(updated);
});
// The assignee may change between opening a task and saving its status or comment.
async function saveCurrentTask(task) {
 task.$where = { tenantId: task.tenantId, assigneeId: task.assigneeId, archived: false };
 try { await task.save(); }
 catch (e) {
   if (e.name === 'DocumentNotFoundError') fail(409,'This task changed. Refresh the task list.');
   throw e;
 }
}
router.patch('/tasks/:id/status',async(req,res)=>{
 const u=req.user,{task,project}=await taskFor(u,req.params.id);if(project.archived||task.archived)fail(409,'Archived work cannot be changed');
 const status=pick(req.body.status,statuses),previous=task.status;
 if (task.historyOnly && status!=='In Review') task.historyOnly=undefined;
 task.status=status;
 await saveCurrentTask(task);await syncProjects(u.tenantId,[project._id]);await audit(u,'updated task progress',{taskId:task._id,from:previous,to:status});res.json(task);
});
router.post('/tasks/:id/comments',async(req,res)=>{
 const u=req.user,{task,project}=await taskFor(u,req.params.id);if(project.archived||task.archived)fail(409,'Archived work cannot be changed');
 const note=text(req.body.text||'',2000),attachment=text(req.body.attachment||'',1000);if(!note&&!attachment)fail(400,'Enter a comment or attachment link');
 if(attachment&&!/^https?:\/\//i.test(attachment))fail(400,'Use a valid HTTP(S) attachment link');
 const account=await User.findOne({_id:u._id,tenantId:u.tenantId}).select('name');task.comments.push({authorId:u._id,authorName:account.name,text:note,attachment});await saveCurrentTask(task);await audit(u,'commented on task',{taskId:task._id});res.json(task);
});
router.get('/tasks/:id/history',async(req,res)=>{
 const u=req.user,{task}=await taskFor(u,req.params.id);
 res.json(await Audit.find({tenantId:u.tenantId,'details.taskId':task._id}).populate('userId','name').select('action details createdAt userId').sort({createdAt:-1}).limit(100).lean());
});
// Billing is the manager's decision: employees log hours, the project manager marks them.
async function billingProject(u,id){const p=await projectFor(u,id);if(!canManage(u,p))fail(403,'Only the project manager can see billing');return p;}
router.get('/:id/hours',leaders,async(req,res)=>{
 const u=req.user,p=await billingProject(u,req.params.id);
 const sheets=await Sheet.find({tenantId:u.tenantId,'entries.projectId':p._id}).populate({path:'employeeId',select:'name',match:{tenantId:u.tenantId}}).lean();
 const rows=sheets.flatMap(s=>s.entries.filter(e=>e.taskId&&same(e.projectId,p._id)&&e.hours>0).map(e=>{
  const d=new Date(s.weekStart);d.setDate(d.getDate()+e.day);
  return {sheetId:s._id,taskId:e.taskId,day:e.day,date:d.toLocaleDateString('en-CA'),name:s.employeeId?.name||'Employee',own:same(s.employeeId?._id,u.employeeId),start:e.start,task:e.task,notes:e.notes,hours:e.hours,billedHours:e.billedHours??null,final:d.toLocaleDateString('en-CA')<today()||['Pending','Approved'].includes(s.status)};
 }));
 res.json(rows.sort((a,b)=>b.date.localeCompare(a.date)));
});
router.patch('/:id/hours',leaders,async(req,res)=>{
 const u=req.user,p=await billingProject(u,req.params.id),{sheetId,taskId,day,start,billable}=req.body;
 if(![true,false,null].includes(billable))fail(400,'Choose a valid option');
 const sheet=await Sheet.findOne({_id:validId(sheetId),tenantId:u.tenantId});
 if(!sheet)fail(404,'Hours not found');
 if(same(sheet.employeeId,u.employeeId))fail(403,'Another manager must mark your own hours');
 const entry=sheet.entries.find(e=>same(e.taskId,validId(taskId))&&e.day===Number(day)&&(e.start||'')===(start||'')&&same(e.projectId,p._id));
 if(!entry)fail(404,'Hours not found');
 const worked=new Date(sheet.weekStart);worked.setDate(worked.getDate()+entry.day);
 if(worked.toLocaleDateString('en-CA')>=today()&&!['Pending','Approved'].includes(sheet.status))fail(409,'Hours can be marked after the day is over');
 entry.billedHours=billable===null?undefined:billable?entry.hours:0;
 await sheet.save();await audit(u,'marked billing',{projectId:p._id,taskId:entry.taskId,timesheetId:sheet._id,day:entry.day,billable});res.json({ok:true});
});
router.put('/tasks/:id/worklog',async(req,res)=>{
 const u=req.user,{task,project}=await taskFor(u,req.params.id);if(!canWork(u,task)||project.archived||task.archived)fail(403,'Only the assigned employee can log work');
 weekOf(req.body.date);
 const {start,end}=req.body,{hours}=span(start,end),notes=text(req.body.notes||'',2000);
 try{
 const result=await mongoose.connection.transaction(async session=>{
  const fresh=await Task.findOne({_id:task._id,tenantId:u.tenantId,assigneeId:u.employeeId,archived:false}).session(session);if(!fresh||!await Project.exists({_id:project._id,tenantId:u.tenantId,archived:false}).session(session))fail(409,'Task or project changed');
  const sheet=await changeDay(u,req.body.date,session,(entries,day)=>upsertTaskEntry(entries,{day,taskId:task._id,projectId:project._id,project:project.name,task:task.title,start,end,hours,notes}).entries);
  await audit(u,'logged project work',{taskId:task._id,timesheetId:sheet._id,date:req.body.date,hours},session);return sheet;
 });res.json(result);
 }catch(e){if(e.code===11000)fail(409,'Week changed; refresh and retry');throw e;}
});
module.exports=router;
