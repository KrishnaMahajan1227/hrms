const mongoose = require('mongoose');

const locationSchema = new mongoose.Schema({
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
  address: {
    type: String,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

locationSchema.index({tenantId:1,name:1},{unique:true});
module.exports = mongoose.model('Location', locationSchema);