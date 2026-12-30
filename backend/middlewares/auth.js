// backend/middlewares/auth.js
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Employee = require('../models/Employee');

const Company = require('../models/Company');
const { Types } = require('mongoose');
const { resolveWeeklyOffs } = require('../utils/weeklyOff');

// One round trip. Every protected request still reads current account, workspace
// and employee linkage. Never cache access decisions or trust JWT role claims.
async function currentAccount(id) {
  if (typeof id !== 'string' || !/^[a-f0-9]{24}$/i.test(id)) return null;
  const [account] = await User.aggregate([
    { $match: { _id: new Types.ObjectId(id) } },
    { $project: { tenantId:1, role:1, name:1, email:1, duty:1, modules:1,
      sessionVersion:1, disabled:1, mustChangePassword:1, activationRequired:1, activationExpires:1 } },
    { $lookup: {
      from: Company.collection.name, localField:'tenantId', foreignField:'tenantId',
      pipeline: [{ $project:{status:1,name:1,weeklyOffs:1} }], as:'companies'
    }},
    { $lookup: {
      from: Employee.collection.name, let:{account:'$_id', company:'$tenantId'},
      pipeline: [
        { $match:{ $expr:{ $and:[{$eq:['$userId','$$account']},{$eq:['$tenantId','$$company']}] } } },
        { $limit:1 }, { $project:{_id:1,location:1} }
      ], as:'profiles'
    }}
  ]);
  return account;
}

const authMiddleware = async (req, res, next) => {
  const token = req.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return res.status(401).json({ code: 'SESSION_INVALID', message: 'No token, authorization denied' });

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return res.status(401).json({ code: 'SESSION_INVALID', message: 'Token is not valid' });
  }

  const user = await currentAccount(decoded._id);
  if (!user || !user.tenantId || user.disabled || (user.activationExpires && user.activationExpires<=new Date()) || (decoded.version || 0) !== (user.sessionVersion || 0)) return res.status(401).json({ code: 'SESSION_INVALID', message: 'User not found' });

  const passwordAccess=req.baseUrl==='/api/auth' && ['/me','/logout','/password'].includes(req.path);
  if ((user.mustChangePassword || user.activationRequired || user.activationExpires) && !passwordAccess)
    return res.status(403).json({message:'Change your initial password to continue.'});
  if (user.role==='Superadmin') {
    if (!(req.baseUrl==='/api/platform' || (req.baseUrl==='/api/auth' && ['/me','/logout','/password'].includes(req.path)))) return res.status(403).json({message:'Company access requires a company account'});
  } else if (user.companies.some(company => company.status !== 'Active')) {
    return res.status(401).json({code:'SESSION_INVALID',message:'Workspace access is unavailable'});
  }
  const [employee] = user.profiles;
  const weeklyOffs = resolveWeeklyOffs(user.companies[0]);
  delete user.profiles;
  delete user.companies;
  if (user.role !== 'Superadmin') await require('../utils/leaveYear').ensureLeaveYear(user.tenantId);
  req.user = { ...user, modules:require('../utils/workforce').effectiveModules(user),
    employeeId:employee?._id || null, location:employee?.location || '', weeklyOffs };
  next();
};

const roleMiddleware = (roles = [], duties = []) => (req, res, next) => {
  if (!req.user || !req.user.role) {
    return res.status(401).json({ message: 'Unauthorized' });
  }
  if (roles.length && !roles.includes(req.user.role) && !duties.includes(req.user.duty)) {
    return res.status(403).json({ message: 'Forbidden: insufficient role' });
  }
  next();
};

module.exports = { authMiddleware, roleMiddleware };
