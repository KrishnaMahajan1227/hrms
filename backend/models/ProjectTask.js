const mongoose=require('mongoose');
const Id=mongoose.Schema.Types.ObjectId;
const schema=new mongoose.Schema({
 tenantId:{type:String,required:true,index:true},projectId:{type:Id,ref:'Project',required:true,index:true},
 title:{type:String,required:true,trim:true,maxlength:160},description:{type:String,default:'',maxlength:4000},
 parentId:{type:Id,ref:'ProjectTask',default:null},assigneeId:{type:Id,ref:'Employee',required:true,index:true},
 startDate:Date,dueDate:Date, 
 // Kept for old records only: tasks have no timeline of their own, the project does.
 
 priority:{type:String,enum:['Low','Medium','High','Urgent'],default:'Medium'},
 status:{type:String,enum:['To Do','In Progress','On Hold','In Review','Completed'],default:'To Do'},
 progress:{type:Number,min:0,max:100,default:0},estimatedHours:{type:Number,min:0,max:10000,default:0},
 selfAdded:Boolean, historyOnly:Boolean, plannedDates:{type:[String],default:undefined},
 comments:[{authorId:{type:Id,ref:'User'},authorName:String,text:{type:String,maxlength:2000},attachment:{type:String,maxlength:1000},at:{type:Date,default:Date.now}}],
 archived:{type:Boolean,default:false},createdBy:{type:Id,ref:'User',required:true}
},{timestamps:true});
schema.index({tenantId:1,assigneeId:1,archived:1});schema.index({tenantId:1,projectId:1});
schema.index({ tenantId:1, assigneeId:1, archived:1, dueDate:1 });
module.exports=mongoose.model('ProjectTask',schema);
