const mongoose = require('mongoose');

const designationSchema = new mongoose.Schema({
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
  departmentId: { type: mongoose.Schema.Types.ObjectId, ref:'Department', default:null },
  description: {
    type: String,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

designationSchema.index({tenantId:1,name:1},{unique:true});
module.exports = mongoose.model('Designation', designationSchema);