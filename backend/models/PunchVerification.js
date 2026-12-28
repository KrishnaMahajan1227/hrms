const mongoose = require('mongoose');
const { Schema } = mongoose;
const site = new Schema({ name: String, latitude: Number, longitude: Number, radius: Number }, { _id: false });
const settings = new Schema({
  tenantId: { type:String, required:true, unique:true }, revision: Number,
  gps: Boolean, selfie: Boolean, fence: Boolean, onExit: Boolean,
  accuracy: Number, retainDays: Number, sites: [site]
}, { timestamps:true });
const scope = {
  tenantId:{type:String, required:true}, employeeId:{type:Schema.Types.ObjectId, required:true},
  action:{type:String, enum:['punch-in','punch-out'],required:true},
  expiresAt:{type:Date, required:true, expires:0}
};
const capture = new Schema({ ...scope, userId:Schema.Types.ObjectId, revision:Number, day:Date, issued:Date });
const evidence = new Schema({
  ...scope, attendanceId:{type:Schema.Types.ObjectId,required:true}, at:Date,
  revision:Number, latitude:Number, longitude:Number, accuracy:Number, locatedAt:Date,
  site:String, distance:Number, radius:Number, exemption:String, photo:{type:Buffer,select:false}
});
evidence.index({tenantId:1, attendanceId:1, action:1},{unique:true});
module.exports = {
  Settings: mongoose.model('PunchSettings',settings),
  Capture: mongoose.model('PunchCapture',capture),
  Evidence: mongoose.model('PunchEvidence',evidence)
};
