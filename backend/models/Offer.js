const mongoose = require('mongoose');

const OfferSchema = new mongoose.Schema({
  tenantId:   { type: String, required: true, index: true },

  candidateId:{ type: mongoose.Schema.Types.ObjectId, ref: 'Candidate', required: true, index: true },

  title:      { type: String, required: true },      // e.g., "Software Engineer - L2"
  salary:     { type: String, default: '' },         // "₹12 LPA", "80k/yr"
  startDate:  { type: Date, default: null },         // ₹12 LPAproposed DOJ
  notes:      { type: String, default: '' },
  attachments:{ type: [String], default: [] },       // URLs (Cloudinary/Drive)

  status:     { type: String, enum: ['Draft','Sent','Accepted','Declined'], default: 'Draft', index: true },

  createdBy:  { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

OfferSchema.index({ tenantId: 1, candidateId: 1, createdAt: -1 });

module.exports = mongoose.model('Offer', OfferSchema);
