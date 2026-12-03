const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const modules = require('../config/modules');

const userSchema = new mongoose.Schema({
  tenantId: {
    type: String,
    required: true,
    index: true, // For faster queries by tenant
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
  },
  password: {
    type: String,
    select: false,
    required: true,
  },
  name: {
    type: String,
    required: true,
  },
  role: {
    type: String,
    enum: ['Superadmin', 'Admin', 'HR', 'Manager', 'Employee'],
    default: 'Employee',
  },
  duty: { type: String, enum: ['', ...Object.keys(require('../config/accessProfiles'))], default: '' },
  modules: {
    type: [String],
    enum: modules,
    default: [],
  },
  activationExpires: Date,
  activationRequired:Boolean,
  mustChangePassword: {type:Boolean,default:false},
  disabled: { type: Boolean, default: false },
  sessionVersion: { type: Number, default: 0 },
  employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' }, // Add this
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

userSchema.pre('validate', function () {
  const { ownerEmail, platformTenant } = require('../utils/platform');
  if ((this.role==='Superadmin' && (this.email!==ownerEmail || this.tenantId!==platformTenant)) ||
      (this.role!=='Superadmin' && (this.email===ownerEmail || this.tenantId===platformTenant))) {
    this.invalidate('email','This account is reserved');
  }
});

// Hash password before saving
userSchema.pre('save', async function (next) {
  if (!this.isModified('password') || this.$locals.useRegisteredPasswordHash) return next();
  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error) {
    next(error);
  }
});

// Method to compare passwords
userSchema.methods.comparePassword = async function (candidatePassword) {
  return typeof candidatePassword==='string' && Buffer.byteLength(candidatePassword)<=72 && bcrypt.compare(candidatePassword, this.password);
};

module.exports = mongoose.model('User', userSchema);