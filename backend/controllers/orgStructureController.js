const mongoose=require('mongoose');
const Department=require('../models/Department');
const Designation=require('../models/Designation');
const Audit=require('../models/AuditLog');
const {fail}=require('../utils/workforce');

module.exports=function directory(Model){
  const kind=Model.modelName.toLowerCase();
  async function list(req,res){
    res.json(await Model.find({tenantId:req.user.tenantId}).sort({name:1}).lean());
  }
  async function change(req,remove){
    const {tenantId,_id:userId}=req.user;
    const id=req.params.id;
    return mongoose.connection.transaction(async()=>{
      const row=id?await Model.findOne({_id:id,tenantId}):new Model({tenantId});
      if(!row) fail(404,Model.modelName+' not found');
      if(remove){
        if(Model===Department && await Designation.exists({tenantId,departmentId:id})) fail(409,'Reassign this department’s designations before deleting it.');
        await row.deleteOne();
      }else{
        const name=req.body?.name;
        if(typeof name!=='string' || !name.trim() || name.trim().length>120) fail(400,'Enter a name of up to 120 characters.');
        row.name=name.trim();
        if(Model===Designation && req.body.departmentId!==undefined){
          const departmentId=req.body.departmentId || null;
          if(departmentId && !await Department.exists({_id:departmentId,tenantId})) fail(400,'Select a department in this company.');
          row.departmentId=departmentId;
        }
        await row.save();
      }
      const action=(remove?'deleted':id?'updated':'created')+' '+kind;
      await Audit.create({tenantId,userId,action,details:{[kind+'Id']:row._id,name:row.name}});
      return row;
    });
  }
  return {list,save:async(req,res)=>res.status(req.params.id?200:201).json(await change(req,false)),
    remove:async(req,res)=>{await change(req,true);res.json({message:Model.modelName+' deleted successfully'});}};
};
