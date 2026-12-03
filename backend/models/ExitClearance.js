const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  tenantId:{type:String,required:true},
  employeeId:{type:mongoose.ObjectId,ref:'Employee',required:true},
  lastDay:{type:Date,required:true},
  status:{type:String,enum:['In clearance','Completed','Cancelled'],default:'In clearance'},
  steps:[{ _id:false, name:String, by:{type:mongoose.ObjectId,ref:'User'}, at:Date, note:{type:String,maxlength:400} }],
  createdBy:{type:mongoose.ObjectId,ref:'User',required:true}, closedAt:Date,
},{timestamps:true});
schema.index({tenantId:1,employeeId:1},{unique:true,partialFilterExpression:{status:'In clearance'}});
module.exports = mongoose.model('ExitClearance',schema);
