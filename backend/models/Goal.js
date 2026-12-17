// models/Goal.js
const mongoose = require('mongoose');

const GoalSchema = new mongoose.Schema({
  tenantId: { type: String, required: true, index: true },

  // Scope
  ownerType: { type: String, enum: ['Company', 'Team', 'Employee'], required: true },
  ownerId: { type: mongoose.Schema.Types.ObjectId, required: false }, // Employee._id when ownerType='Employee'

  createdBy: {type:mongoose.Schema.Types.ObjectId, ref:'User'},
  feedback: [{author:{type:mongoose.Schema.Types.ObjectId,ref:'User'},note:String,progress:Number,at:{type:Date,default:Date.now}}],

  // Content
  title: { type: String, required: true },
  description: { type: String, default: '' },

  weight: { type: Number, default: 1 }, // 1..100 if you prefer; we normalize when computing
  status: { type: String, enum: ['Active', 'Closed'], default: 'Active' },
  progress: { type: Number, default: 0 }, // 0..100 manual update or roll-up

  startDate: { type: Date, default: null },
  endDate: { type: Date, default: null },

  parentGoalId: { type: mongoose.Schema.Types.ObjectId, ref: 'Goal', default: null }, // optional OKR parent
}, { timestamps: true, optimisticConcurrency:true });

GoalSchema.index({ tenantId: 1, ownerType: 1, ownerId: 1, status: 1 });

module.exports = mongoose.model('Goal', GoalSchema);
