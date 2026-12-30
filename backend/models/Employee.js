const mongoose = require('mongoose');

const employeeSchema = new mongoose.Schema({
  tenantId: { type: String, required: true },
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  phone: { type: String },
  designation: { type: String, required: true },
  department: { type: String, required: true },
  location: { type: String, required: true },
  profileImage: { type: String, default: '' },
  leaveBalance: {
    casual: { type: Number, default: 10, min: 0 },
    sick: { type: Number, default: 7, min: 0 },
    maternity: { type: Number, default: 90, min: 0 },
  },
  scheduleRevision: Number,
  leaveYear: Number,
  managerUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  // inside employeeSchema definition
shiftId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shift', default: null },

});

employeeSchema.index({ tenantId:1, userId:1 });
employeeSchema.index({ tenantId:1, managerUserId:1 });
employeeSchema.index({ tenantId:1, name:1 });
// New staff start the current year with the Admin's leave numbers.
employeeSchema.pre('save', async function () {
  if (!this.isNew) return;
  this.leaveYear ??= new Date().getFullYear();
  const policy = await require('./LeavePolicy').findOne({ tenantId: this.tenantId }).session(this.$session()).lean();
  if (policy) this.leaveBalance = { casual: policy.casual, sick: policy.sick, maternity: policy.maternity };
});

module.exports = mongoose.model('Employee', employeeSchema);