const {passwordError}=require('../../shared/password.mjs');
const User = require('../models/User');
const Company = require('../models/Company');
const { randomBytes } = require('node:crypto');
const platformTenant = '__hr_platform__';
const ownerEmail = 'mahajankrishna2212@gmail.com';
const temporaryAccess = () => ({
  password:randomBytes(18).toString('base64url'),
  activationRequired:false,
  mustChangePassword:true,
  activationExpires:new Date(Date.now()+7*86400000),
});

async function initializeCompanies() {
  const tenants = await User.distinct('tenantId',{role:{$ne:'Superadmin'}});
  for (const tenantId of tenants) {
    await Company.updateOne({tenantId},{$setOnInsert:{name:tenantId,status:'Active'}},{upsert:true});
  }
  const password=process.env.SUPERADMIN_INITIAL_PASSWORD;
  if (!password) return;
  const error=passwordError(password);
  if (error) throw new Error(error);
  const exists=await User.findOne({email:ownerEmail});
  if (exists && exists.role!=='Superadmin') throw new Error('Platform email already belongs to a different account');
  if (!exists) {
    try { await User.create({tenantId:platformTenant,name:'Krishna Mahajan',email:ownerEmail,password,mustChangePassword:true,role:'Superadmin',modules:[]}); }
    catch(e){ if(e.code!==11000 || !await User.exists({email:ownerEmail,role:'Superadmin',tenantId:platformTenant})) throw e; }
  }
}
module.exports={ownerEmail,platformTenant,initializeCompanies,temporaryAccess};
