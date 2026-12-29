const mongoose=require('mongoose');
const Id=mongoose.Schema.Types.ObjectId;
const schema=new mongoose.Schema({
 tenantId:{type:String,required:true,index:true}, name:{type:String,required:true,trim:true,maxlength:140},
 description:{type:String,default:'',maxlength:4000}, client:{type:String,default:'',trim:true,maxlength:140},
 status:{type:String,enum:['Planned','Active','On Hold','Completed'],default:'Active'},
 priority:{type:String,enum:['Low','Medium','High','Urgent'],default:'Medium'},
 startDate:{type:Date,required:true},dueDate:{type:Date,required:true},ownerUserId:{type:Id,ref:'User',required:true},
 memberIds:[{type:Id,ref:'Employee'}], archived:{type:Boolean,default:false},autoCompleted:Boolean,
},{timestamps:true});
schema.index({tenantId:1,ownerUserId:1});schema.index({tenantId:1,memberIds:1});
module.exports=mongoose.model('Project',schema);
