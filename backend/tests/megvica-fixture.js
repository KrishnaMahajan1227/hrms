// Synthetic accounts only. The test harness creates a fresh, uniquely named DB.
const mongoose = require('mongoose');
const {randomUUID} = require('node:crypto');
const User = require('../models/User');
const Employee = require('../models/Employee');
const Company = require('../models/Company');
const {ownerEmail,platformTenant} = require('../utils/platform');
const names = ['krishna','meghna','kartik','sujal','shravni','pradnya','rohan','pranita','anjali'];

module.exports = async function fixture() {
  if (!/^hr_test_[0-9a-f]{32}$/.test(mongoose.connection.name)) throw new Error('Use a disposable test database.');
  const tenantId=randomUUID();
  await Company.create({tenantId,name:'Megvica Global Ventures Pvt Ltd',status:'Active'});
  const users={},staff={};
  const secret=randomUUID();
  for(const key of [...names,'other','platform']) {
    const role = key==='krishna'?'Manager':key==='platform'?'Superadmin':['meghna','other'].includes(key)?'Admin':'Employee';
    const email=key==='platform'?ownerEmail:key+'@megvica.com';
    const name='Test '+key;
    const member=await User.create({tenantId:key==='platform'?platformTenant:tenantId,email,role,name,password:secret});
    users[key]=member;
    if (role==='Admin'||role==='Superadmin') continue;
    staff[key]=await Employee.create({tenantId,userId:member._id,name,email,designation:role==='Manager'?'Delivery Manager':'Engineering Intern',
      department:'Engineering',location:'Pune',managerUserId:role==='Employee'?users.krishna._id:null});
  }
  return {users,staff,secret,tenantId};
};
