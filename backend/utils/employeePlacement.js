const Department = require('../models/Department');
const Designation = require('../models/Designation');
const Location = require('../models/Location');
const Employee = require('../models/Employee');
const {fail, assignments} = require('./workforce');
const {roleForDesignation} = require('./reporting');

const starterTitles = new Map(Object.entries({
  Leadership: ['Managing Director','Chief Executive Officer','Chief Technology Officer','Director of Operations'],
  Engineering: ['Software Engineer','Senior Software Engineer','Engineering Manager','QA Engineer','DevOps Engineer','Engineering Intern'],
  Product: ['Product Manager','Business Analyst','Product Designer'],
  Design: ['UI/UX Designer','Visual Designer','Design Lead'],
  'IT Operations': ['IT Support Engineer','Systems Administrator','Security Analyst'],
  'Project Delivery': ['Project Manager','Delivery Manager','Scrum Master'],
  'Human Resources': ['HR Executive','Recruiter','HR Manager'],
  Finance: ['Accountant','Payroll Specialist','Finance Manager'],
  Sales: ['Sales Executive','Account Manager','Sales Manager'],
  Marketing: ['Marketing Executive','Content Strategist','Marketing Manager'],
  Operations: ['Operations Executive','Facilities Coordinator','Operations Manager'],
}));

async function placementDirectory(tenantId){
  const [departments,titles,pairs,locations]=await Promise.all([
    Department.find({tenantId}).select('name').lean(),
    Designation.find({tenantId}).select('name departmentId').lean(),
    Employee.aggregate([{$match:{tenantId}},{$group:{_id:{department:'$department',designation:'$designation'}}}]),
    Location.distinct('name',{tenantId}),
  ]);
  // Ignore incomplete historical rows instead of failing the entire selector.
  const named=s=>typeof s==='string' && s.trim();
  const names=new Map(departments.filter(d=>named(d.name)).map(d=>[String(d._id),d.name]));
  const grouped=new Map();
  function group(dept){
    if(!grouped.has(dept)) grouped.set(dept,new Set());
    return grouped.get(dept);
  }
  for(const name of names.size?names.values():starterTitles.keys()) group(name);
  const scoped=new Map(titles.filter(t=>t.departmentId).map(t=>[t.name,names.get(String(t.departmentId))]));
  for(const {_id:pair} of pairs){
    if(!named(pair?.department)) continue;
    const set=group(pair.department);
    if(named(pair.designation) && (!scoped.has(pair.designation)||scoped.get(pair.designation)===pair.department)) set.add(pair.designation);
  }
  const sort=(a,b)=>a.localeCompare(b);
  return {departments:[...grouped].sort(([a],[b])=>sort(a,b)).map(([name,set])=>{
    for(const title of starterTitles.get(name)||[]) if(!scoped.has(title)) set.add(title);
    for(const title of titles) if(named(title.name) && (!title.departmentId || scoped.get(title.name)===name)) set.add(title.name);
    return {name,designations:[...set].sort(sort)};
  }),locations:locations.filter(named).sort(sort)};
}

async function placementOptions(req,res){
  const options = await placementDirectory(req.user.tenantId);
  res.json({...options, accessProfiles:Object.entries(assignments).map(([name,value])=>({name,role:value.role})), designationRoles:Object.fromEntries(options.departments.flatMap(d=>d.designations.map(title=>[title,roleForDesignation(title)])))});
}

async function checkPlacement(tenantId,department,designation){
  const title=await Designation.findOne({tenantId,name:designation}).select('departmentId').lean();
  if(title?.departmentId && !await Department.exists({_id:title.departmentId,tenantId,name:department}))
    fail(400,'Select a designation assigned to this department.');
}

module.exports={placementDirectory,placementOptions,checkPlacement};
