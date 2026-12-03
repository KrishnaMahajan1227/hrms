// backend/models/ReviewTemplate.js
const mongoose = require('mongoose');
const { Schema } = mongoose;

const QuestionSchema = new Schema({
  key:       { type: String, required: true },   // unique identifier (e.g. "delivery")
  label:     { type: String, required: true },   // Human-readable label
  weight:    { type: Number, default: 1 },       // Weight for averaging
});

const SectionSchema = new Schema({
  title:     { type: String, required: true },   // Section name (e.g. "Core Competencies")
  questions: { type: [QuestionSchema], default: [] },
});

const ReviewTemplateSchema = new Schema({
  tenantId:  { type: String, required: true },   // Multi-tenant support
  name:      { type: String, required: true },   // Template name
  sections:  { type: [SectionSchema], default: [] },

  active:    { type: Boolean, default: true },   // Used by ensureDefaultTemplate
}, { timestamps: true });

// Avoid OverwriteModelError in watch mode
module.exports = mongoose.models.ReviewTemplate ||
                 mongoose.model('ReviewTemplate', ReviewTemplateSchema);
