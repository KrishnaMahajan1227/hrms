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
  managerUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  // inside employeeSchema definition
shiftId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shift', default: null },

});

module.exports = mongoose.model('Employee', employeeSchema);