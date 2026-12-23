const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  tenantId:{type:String,unique:true,required:true},
  name:{type:String,required:true,maxlength:140},
  ownerPasswordHash:{type:String,select:false},
  contactName:{type:String,maxlength:120},
  contactEmail:{type:String,maxlength:254},
  // Unset means the default from utils/weeklyOff.js.
  weeklyOffs:{type:[Number],default:undefined},
  status:{type:String,enum:['Pending','Active','Suspended','Rejected','Archived'],required:true},
},{timestamps:true});
schema.index({contactEmail:1},{unique:true,partialFilterExpression:{status:'Pending'}});
module.exports = mongoose.model('Company',schema);
