const {passwordError}=require('../../shared/password.mjs');
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const User = require('../models/User');
const modules = require('../config/modules');

async function provision() {
  const { MONGO_URI, ADMIN_TENANT, ADMIN_EMAIL, ADMIN_NAME, ADMIN_PASSWORD } = process.env;
  const reset = process.argv.includes('--reset-password');
  if (!MONGO_URI || !ADMIN_TENANT?.trim() || !ADMIN_NAME?.trim()
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ADMIN_EMAIL || '')
      || passwordError(ADMIN_PASSWORD)) {
    throw new Error('Set MONGO_URI, ADMIN_TENANT, ADMIN_EMAIL, ADMIN_NAME and ADMIN_PASSWORD (12 characters minimum, 72 bytes maximum).');
  }
  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  await User.init();
  const email = ADMIN_EMAIL.trim().toLowerCase();
  const tenantId = ADMIN_TENANT.trim();
  const existing = await User.findOne({ email });
  if (existing) {
    if (!reset || existing.tenantId !== tenantId || existing.role !== 'Admin') {
      throw new Error('Account already exists. Password reset requires a matching administrator and tenant.');
    }
    existing.password = ADMIN_PASSWORD;
    existing.activationRequired = false;
    existing.mustChangePassword = false;
    existing.activationExpires = undefined;
    existing.sessionVersion = (existing.sessionVersion || 0) + 1;
    await existing.save();
    console.log('Administrator password updated.');
    return;
  }
  if (reset) throw new Error('Administrator account not found.');
  await User.create({ tenantId, email, name: ADMIN_NAME.trim(), password: ADMIN_PASSWORD, role: 'Admin', modules });
  console.log('Administrator account created.');
}

provision().catch(error => {
  console.error(error.name === 'Error' ? error.message : 'Could not provision the administrator (' + error.name + ').');
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
