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
  const match = {'entries.taskId':{$in:visible.map(t=>t._id)}};
  // Exclude unrelated weeks before expanding their entries. Filter again
  // afterwards so unrelated entries in a matching week never count.
  const hours = !visible.length ? [] : await Sheet.aggregate([
    {$match:{...base,...match}}, {$unwind:'$entries'}, {$match:match},
    {$group:{_id:'$entries.taskId',hours:{$sum:'$entries.hours'},
      approvedHours:{$sum:{$cond:[{$eq:['$status','Approved']},'$entries.hours',0]}}}}
  ]);
  const work = new Map(hours.map(h=>[String(h._id),h]));
  const byProject = new Map();
  for (const task of visible) {
    if (task.archived) continue;
    const key = String(task.projectId);
    const stats = byProject.get(key) || {count:0,completed:0,total:0};
    stats.count++;
    stats.completed += Number(task.status==='Completed');
    stats.total += task.progress || 0;
    byProject.set(key,stats);
  }
  res.json({
    canImportMegvica:megvica.eligible(u),
    projects:projects.map(p=>{
      const s = byProject.get(String(p._id));
      return {...p,canManage:canManage(u,{...p,ownerUserId:p.ownerUserId?._id}),
        taskCount:s?.count||0,completed:s?.completed||0,progress:s?Math.round(s.total/s.count):0};
    }),
    tasks:visible.map(t=>{
      const totals = work.get(String(t._id));
      return {...t,actualHours:totals?.hours||0,approvedHours:totals?.approvedHours||0};
    })
  });
});
router.get('/my-tasks',async(req,res)=>{
 const u=req.user;if(!u.employeeId)return res.json([]);
 const tasks=await Task.find({tenantId:u.tenantId,assigneeId:u.employeeId,archived:false}).select('title projectId startDate dueDate status historyOnly plannedDates description').populate({path:'projectId',select:'name archived',match:{tenantId:u.tenantId}}).sort({dueDate:1}).lean();
 res.json(tasks.filter(t=>t.projectId&&!t.projectId.archived).map(t=>({_id:t._id,title:t.title,projectId:t.projectId._id,project:t.projectId.name,startDate:t.startDate,dueDate:t.dueDate,status:t.status,historyOnly:t.historyOnly,plannedDates:t.plannedDates,plan:t.plannedDates?.length?t.description:undefined})));
});
router.post('/',leaders,async(req,res)=>{
 const u=req.user,fields=await projectInput(u,req.body);
 const row=await Project.create({tenantId:u.tenantId,...fields});await audit(u,'created project',{projectId:row._id});res.status(201).json(row);
});
// Moves open tasks with the project start date, then keeps them inside the new range.
function reschedule(task,oldStart,start,due){
 const move=+start-+oldStart;
 const within=value=>new Date(Math.min(+due,Math.max(+start,+value+move)));
 const startDate=within(task.startDate),dueDate=within(task.dueDate);
 if(+startDate===+task.startDate&&+dueDate===+task.dueDate)return false;
 Object.assign(task,{startDate,dueDate,plannedDates:undefined,historyOnly:undefined});
 return true;
}
router.put('/:id',leaders,async(req,res)=>{
 const u=req.user,current=await projectFor(u,req.params.id);if(!canManage(u,current))fail(403,'Project access denied');
 const fields=await projectInput(u,req.body,current);
 const result=await mongoose.connection.transaction(async session=>{
  const p=await Project.findOne({_id:current._id,tenantId:u.tenantId}).session(session);
  if(!p||!canManage(u,p))fail(409,'Project changed. Reload and try again.');
  const tasks=await Task.find({tenantId:u.tenantId,projectId:p._id,archived:false,status:{$ne:'Completed'}}).session(session);
  if(tasks.some(t=>!fields.memberIds.some(id=>same(id,t.assigneeId))))fail(409,'Reassign open tasks before removing team members');
  const moved=req.body.shiftTasks===true?tasks.filter(t=>reschedule(t,p.startDate,fields.startDate,fields.dueDate)):[];
  if(tasks.some(t=>t.startDate<fields.startDate||t.dueDate>fields.dueDate))fail(409,'Some open tasks fall outside these dates. Tick "Move open task dates" or adjust them first.');
  if(fields.status==='Completed'&&tasks.length)fail(409,'Complete open tasks before completing the project');
  const before={name:p.name,status:p.status,startDate:p.startDate,dueDate:p.dueDate,ownerUserId:p.ownerUserId};
  Object.assign(p,fields);if(typeof req.body.archived==='boolean'){if(req.body.archived&&tasks.length)fail(409,'Complete open tasks before archiving');p.archived=req.body.archived;}
  for(const task of moved){await task.save({session});await audit(u,'updated project task',{taskId:task._id,startDate:task.startDate,dueDate:task.dueDate},session);}
  await p.save({session});await audit(u,'updated project',{projectId:p._id,before,movedTasks:moved.length},session);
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
  await audit(u,'deleted project task',{projectId:project._id,taskId:task._id,tasks:removed(tasks),loggedHours},session);
  return {tasks:tasks.length,loggedHours};
 });
 res.json(result);
});
async function taskInput(u,b,p,existing){
 const assigneeId=validId(b.assigneeId);
 if(!p.memberIds.some(id=>same(id,assigneeId))||!(await roster(u)).some(e=>same(e._id,assigneeId)))fail(400,'Choose an active project team member');
 const startDate=date(b.startDate),dueDate=date(b.dueDate);
 if(startDate>dueDate||startDate<p.startDate||dueDate>p.dueDate)fail(400,'Task dates must fall within the project dates');
 let parentId=b.parentId?validId(b.parentId):null;
 if(parentId){
  if(same(parentId,existing?._id))fail(400,'Task cannot be its own parent');
  const parent=await Task.findOne({_id:parentId,tenantId:u.tenantId,projectId:p._id,parentId:null,archived:false});if(!parent)fail(400,'Choose a top-level task');
  if(existing&&await Task.exists({tenantId:u.tenantId,parentId:existing._id}))fail(400,'A parent task cannot become a subtask');
 }
 return {title:text(b.title,160,true),description:text(b.description||'',4000),assigneeId,startDate,dueDate,parentId,priority:pick(b.priority||'Medium',priorities),estimatedHours:num(b.estimatedHours??0,0,10000)};
}
// A team member can add their own task: always assigned to themselves, inside the project dates.
function ownTaskInput(u,b,p){
 if(!u.employeeId||!p.memberIds.some(id=>same(id,u.employeeId)))fail(403,'You can add tasks only to projects you belong to');
 if(p.status==='Completed')fail(409,'This project is completed');
 return {title:text(b.title,160,true),description:text(b.description||'',4000),assigneeId:u.employeeId,startDate:p.startDate,dueDate:p.dueDate,selfAdded:true};
}
router.post('/:id/tasks',async(req,res)=>{
 const u=req.user,p=await projectFor(u,req.params.id);if(p.archived)fail(403,'Project is not editable');
 const fields=canManage(u,p)?await taskInput(u,req.body,p):ownTaskInput(u,req.body,p);const task=await Task.create({tenantId:u.tenantId,projectId:p._id,createdBy:u._id,...fields});await audit(u,'assigned project task',{projectId:p._id,taskId:task._id,assigneeId:task.assigneeId});res.status(201).json(task);
});
router.put('/tasks/:id',leaders,async(req,res)=>{
 const u=req.user,{task,project}=await taskFor(u,req.params.id);if(!canManage(u,project)||project.archived||task.archived)fail(403,'Task is not editable');
 const previous=task.assigneeId, fields=await taskInput(u,req.body,project,task);
 if (+fields.startDate!==+task.startDate || +fields.dueDate!==+task.dueDate) {
  // A rescheduled task follows the manager's dates instead of the import calendar.
  task.plannedDates=undefined;
  task.historyOnly=undefined;
 }
 Object.assign(task,fields);await task.save();await audit(u,'updated project task',{taskId:task._id,previousAssignee:previous,assigneeId:task.assigneeId});res.json(task);
});
router.patch('/tasks/:id/status',async(req,res)=>{
 const u=req.user,{task,project}=await taskFor(u,req.params.id);if(project.archived||task.archived)fail(409,'Archived work cannot be changed');
 const status=pick(req.body.status,statuses),previous=task.status;
 if (task.historyOnly && status!=='In Review') task.historyOnly=undefined;
 task.status=status;task.progress=status==='Completed'?100:status==='To Do'?0:Math.min(99,num(req.body.progress??(task.progress===100?0:task.progress),0,100));
 await task.save();await audit(u,'updated task progress',{taskId:task._id,from:previous,to:status,progress:task.progress});res.json(task);
});
router.post('/tasks/:id/comments',async(req,res)=>{
 const u=req.user,{task,project}=await taskFor(u,req.params.id);if(project.archived||task.archived)fail(409,'Archived work cannot be changed');
 const note=text(req.body.text||'',2000),attachment=text(req.body.attachment||'',1000);if(!note&&!attachment)fail(400,'Enter a comment or attachment link');
 if(attachment&&!/^https?:\/\//i.test(attachment))fail(400,'Use a valid HTTP(S) attachment link');
 const account=await User.findOne({_id:u._id,tenantId:u.tenantId}).select('name');task.comments.push({authorId:u._id,authorName:account.name,text:note,attachment});await task.save();await audit(u,'commented on task',{taskId:task._id});res.json(task);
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
  return {sheetId:s._id,taskId:e.taskId,day:e.day,date:d.toLocaleDateString('en-CA'),name:s.employeeId?.name||'Employee',own:same(s.employeeId?._id,u.employeeId),task:e.task,notes:e.notes,hours:e.hours,billedHours:e.billedHours??null,status:s.status};
 }));
 res.json(rows.sort((a,b)=>b.date.localeCompare(a.date)));
});
router.patch('/:id/hours',leaders,async(req,res)=>{
 const u=req.user,p=await billingProject(u,req.params.id),{sheetId,taskId,day,billable}=req.body;
 if(![true,false,null].includes(billable))fail(400,'Choose a valid option');
 const sheet=await Sheet.findOne({_id:validId(sheetId),tenantId:u.tenantId,status:{$in:['Pending','Approved']}});
 if(!sheet)fail(409,'Only submitted or approved hours can be marked');
 if(same(sheet.employeeId,u.employeeId))fail(403,'Another manager must mark your own hours');
 const entry=sheet.entries.find(e=>same(e.taskId,validId(taskId))&&e.day===Number(day)&&same(e.projectId,p._id));
 if(!entry)fail(404,'Hours not found');
 entry.billedHours=billable===null?undefined:billable?entry.hours:0;
 await sheet.save();await audit(u,'marked billing',{projectId:p._id,taskId:entry.taskId,timesheetId:sheet._id,day:entry.day,billable});res.json({ok:true});
});
router.put('/tasks/:id/worklog',async(req,res)=>{
 const u=req.user,{task,project}=await taskFor(u,req.params.id);if(!canWork(u,task)||project.archived||task.archived)fail(403,'Only the assigned employee can log work');
 const {weekStart,day}=weekOf(req.body.date);
 if ((task.historyOnly||task.plannedDates?.length) && (req.body.date<task.startDate.toISOString().slice(0,10)||req.body.date>task.dueDate.toISOString().slice(0,10)))
   fail(400,'Choose a work date inside this assignment.');
 const now=new Date(),localToday=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
 if(req.body.date>localToday)fail(400,'Cannot log future work');
 const entry={day,taskId:task._id,projectId:project._id,project:project.name,task:task.title,hours:num(req.body.hours,0,24),notes:text(req.body.notes||'',2000)};
 try{
 const result=await mongoose.connection.transaction(async session=>{
  const fresh=await Task.findOne({_id:task._id,tenantId:u.tenantId,assigneeId:u.employeeId,archived:false}).session(session);if(!fresh||!await Project.exists({_id:project._id,tenantId:u.tenantId,archived:false}).session(session))fail(409,'Task or project changed');
  let sheet=await Sheet.findOne({tenantId:u.tenantId,employeeId:u.employeeId,weekStart}).session(session);
  if(sheet&&['Pending','Approved'].includes(sheet.status))fail(409,'Submitted or approved timesheet is locked');
  const next=upsertTaskEntry(sheet?.entries.map(e=>e.toObject())||[],entry);
  if(!sheet)sheet=new Sheet({tenantId:u.tenantId,employeeId:u.employeeId,weekStart,status:'Draft'});
  Object.assign(sheet,next,{status:'Draft',approverId:null,rejectReason:''});await sheet.save({session});
  await audit(u,'logged project work',{taskId:task._id,timesheetId:sheet._id,day,hours:entry.hours},session);return sheet;
 });res.json(result);
 }catch(e){if(e.code===11000)fail(409,'Week changed; refresh and retry');throw e;}
});
module.exports=router;
