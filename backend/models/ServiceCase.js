const mongoose = require('mongoose');

const caseSchema = new mongoose.Schema({
  tenantId: { type:String, required:true },
  employeeId: { type:mongoose.ObjectId, ref:'Employee', required:true },
  category: { type:String, required:true },
  subject: { type:String, trim:true, maxlength:120, required:true },
  description: { type:String, trim:true, maxlength:2000, required:true },
  status: { type:String, required:true },
  requestKey: String,
  handler: { type:mongoose.ObjectId, ref:'User', default:null },
  amountPaise: Number,
  spentOn: Date,
  receipt: { type:String, maxlength:600 },
  events: [{
    _id:false, status:String, by:{ type:mongoose.ObjectId, ref:'User' }, at:Date,
    note:{ type:String, maxlength:600 },
  }],
}, { timestamps:true });
caseSchema.index({ tenantId:1, employeeId:1, _id:-1 });
caseSchema.index({ tenantId:1, category:1, status:1, _id:-1 });
caseSchema.index({ tenantId:1, employeeId:1, requestKey:1 }, { unique:true, partialFilterExpression:{ requestKey:{ $type:'string' } } });
module.exports = mongoose.model('ServiceCase', caseSchema);
