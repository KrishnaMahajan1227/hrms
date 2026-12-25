const mongoose = require('mongoose');

const InterviewSchema = new mongoose.Schema({
  when: { type: Date, default: null },
  type: { type: String, default: '' },
  interviewerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  feedback: { type: String, default: '' },
}, { _id: false });

const CandidateSchema = new mongoose.Schema({
  tenantId: { type: String, required: true, index: true },
  jobId: { type: mongoose.Schema.Types.ObjectId, ref: 'Job', default: null },

  name: { type: String, required: true },
  email: { type: String, default: '', index: true },
  phone: { type: String, default: '' },

  source: { type: String, default: '' },
  tags: { type: [String], default: [] },
  tagsText: { type: String, default: '' },
  notes: { type: String, default: '' },

  resumeUrl: { type: String, default: '' },
  resumePublicId: { type: String, default: '' },
  resumeName: { type: String, default: '' },
  // What the applicant wrote. `notes` belongs to the hiring team.
  coverNote: { type: String, default: '' },
  rating: { type: Number, min: 0, max: 5, default: 0 },

  hireCompleted: { type: Boolean, default: false },
  stage: { type: String, enum: ['Applied','Screening','Interview','Offer','Hired','Rejected'], default: 'Applied', index: true },

  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  interviews: { type: [InterviewSchema], default: [] },
}, { timestamps: true });

CandidateSchema.index({ name: 'text', email: 'text', phone: 'text', tagsText: 'text' });
CandidateSchema.index({ tenantId: 1, tags: 1 });
CandidateSchema.index({ tenantId: 1, stage: 1, updatedAt: -1 });

module.exports = mongoose.model('Candidate', CandidateSchema);
