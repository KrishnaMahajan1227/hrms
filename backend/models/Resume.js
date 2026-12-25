const mongoose = require('mongoose');

// CV files sent through the careers form. Kept apart from Candidate so lists stay light.
const schema = new mongoose.Schema({
  tenantId: { type: String, required: true },
  candidateId: { type: mongoose.Schema.Types.ObjectId, ref: 'Candidate', required: true },
  filename: { type: String, required: true },
  mime: { type: String, required: true },
  data: { type: Buffer, required: true },
}, { timestamps: true });
schema.index({ tenantId: 1, candidateId: 1 });

module.exports = mongoose.model('Resume', schema);
