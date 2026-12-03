const mongoose = require('mongoose');

const departmentSchema = new mongoose.Schema({
  tenantId: {
    type: String,
    required: true,
    index: true,
  },
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 120,
  },
  description: {
    type: String,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

departmentSchema.index({tenantId:1,name:1},{unique:true});
module.exports = mongoose.model('Department', departmentSchema);