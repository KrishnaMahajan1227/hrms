const mongoose = require('mongoose');

const JobSchema = new mongoose.Schema({
  tenantId: { type: String, required: true, index: true },

  title: { type: String, required: true },
  code: { type: String, default: '' },

  departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null },
  designationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Designation', default: null },
  locationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location', default: null },

  description: { type: String, default: '' },
  requirements: { type: String, default: '' },
  // Shown on careers websites and used by their department cards.
  team: { type: String, default: '', trim: true, maxlength: 60 },
  workLocation: { type: String, default: '', maxlength: 120 },
  experience: { type: String, default: '', maxlength: 60 },

  employmentType: {
    type: String,
    enum: ['Full-Time', 'Part-Time', 'Contract', 'Intern', 'Temporary'],
    default: 'Full-Time'
  },

  status: { type: String, enum: ['Draft', 'Open', 'Closed'], default: 'Draft', index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

JobSchema.index({ tenantId: 1, title: 1 });

module.exports = mongoose.model('Job', JobSchema);
