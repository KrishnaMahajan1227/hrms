// backend/middlewares/auth.js
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Employee = require('../models/Employee');

const authMiddleware = async (req, res, next) => {
  const token = req.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return res.status(401).json({ code: 'SESSION_INVALID', message: 'No token, authorization denied' });

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return res.status(401).json({ code: 'SESSION_INVALID', message: 'Token is not valid' });
  }

  const user = await User.findById(decoded._id).select('tenantId role duty modules sessionVersion disabled mustChangePassword activationRequired activationExpires').lean();
  if (!user || !user.tenantId || user.disabled || (user.activationExpires && user.activationExpires<=new Date()) || (decoded.version || 0) !== (user.sessionVersion || 0)) return res.status(401).json({ code: 'SESSION_INVALID', message: 'User not found' });

  const passwordAccess=req.baseUrl==='/api/auth' && ['/me','/logout','/password'].includes(req.path);
  if ((user.mustChangePassword || user.activationRequired || user.activationExpires) && !passwordAccess)
    return res.status(403).json({message:'Change your initial password to continue.'});
  if (user.role==='Superadmin') {
    if (!(req.baseUrl==='/api/platform' || (req.baseUrl==='/api/auth' && ['/me','/logout','/password'].includes(req.path)))) return res.status(403).json({message:'Company access requires a company account'});
  } else if (await require('../models/Company').exists({tenantId:user.tenantId,status:{$ne:'Active'}})) {
    return res.status(401).json({code:'SESSION_INVALID',message:'Workspace access is unavailable'});
  }
  const employee = await Employee.findOne({ userId: user._id, tenantId: user.tenantId }).select('_id');
  req.user = { ...user, modules:require('../utils/workforce').effectiveModules(user), employeeId: employee?._id || null };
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
