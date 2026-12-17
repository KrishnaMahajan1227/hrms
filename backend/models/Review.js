// models/Review.js
const mongoose = require('mongoose');

const RatingSchema = new mongoose.Schema({
  key: { type: String, required: true },     // question key
  score: { type: Number, min: 1, max: 5, required: true },
  comment: { type: String, default: '' },
}, { _id: false });

const RaterBlockSchema = new mongoose.Schema({
  submittedAt: { type: Date, default: null },
  ratings: { type: [RatingSchema], default: [] },
  comments: { type: String, default: '' },
}, { _id: false });

const PeerSchema = new mongoose.Schema({
  peerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
  submittedAt: { type: Date, default: null },
  ratings: { type: [RatingSchema], default: [] },
  comments: { type: String, default: '' },
}, { _id: false });

const ReviewSchema = new mongoose.Schema({
  tenantId: { type: String, required: true, index: true },
  cycleId: { type: mongoose.Schema.Types.ObjectId, ref: 'ReviewCycle', required: true, index: true },
  employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },

  goalSnapshot: {type:[{title:String,progress:Number,status:String,startDate:Date,endDate:Date,weight:Number}],default:undefined},
  self: { type: RaterBlockSchema, default: () => ({}) },
  manager: { type: RaterBlockSchema, default: () => ({}) },
  peers: { type: [PeerSchema], default: [] },

  finalRating: { type: Number, min: 1, max: 5, default: null },
  calibrationNotes: { type: String, default: '' },

  status: {
    type: String,
    enum: ['Pending', 'Self_Submitted', 'Manager_Submitted', 'Calibrated', 'Closed'],
    default: 'Pending'
  },
}, { timestamps: true });

ReviewSchema.index({ tenantId: 1, cycleId: 1, employeeId: 1 }, { unique: true });

module.exports = mongoose.model('Review', ReviewSchema);
