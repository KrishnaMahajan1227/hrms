const User = require('../models/User');
const Employee = require('../models/Employee');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { body, validationResult } = require('express-validator');

const dummyHash=bcrypt.hashSync(require('node:crypto').randomBytes(24).toString('hex'),10);
const validateLogin = [
  body('email').trim().isEmail().withMessage('Valid email is required'),
  body('password').isString().isLength({min:1,max:256}).withMessage('Password is required'),
];

const login = async (req, res) => {
  // validate request
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array().map(({ path, msg }) => ({ path, msg })) });

  const { email, password } = req.body;

  // find user (with password for comparison)
  const user = await User.findOne({ email:email.trim().toLowerCase() }).select('+password');
  const pending=!user && await require('../models/Company').findOne({contactEmail:email.trim().toLowerCase(),status:'Pending'}).select('+ownerPasswordHash');
  const supplied=password;
  const valid = Buffer.byteLength(supplied)<=72 && await bcrypt.compare(supplied,user?.password || pending?.ownerPasswordHash || dummyHash);
  const expired=user?.activationExpires && user.activationExpires<=new Date();
  if(valid && pending?.ownerPasswordHash) return res.status(403).json({message:'Your company registration is awaiting Superadmin approval. Sign in again after approval.'});
  if (!valid || !user || user.disabled ||
      await require('../models/Company').exists({tenantId:user.tenantId,status:{$ne:'Active'}})) {
    return res.status(401).json({message:'Sign-in failed. Check your credentials or contact your administrator.'});
  }

  if (expired) return res.status(401).json({message:'Your initial password expired. Ask your administrator to reset your password.'});

  // ✅ find the Employee document linked to this user (for employeeId)
  //    (If the user is HR/Admin/Manager without an Employee doc, this will be null — that's fine.)
  const emp = await Employee.findOne({ userId: user._id, tenantId: user.tenantId }).select('_id');
  const employeeId = emp ? emp._id : null;

  // sign JWT with employeeId so middlewares can read it quickly
  const token = jwt.sign(
    { _id: user._id, tenantId: user.tenantId, role: user.role, employeeId, version: user.sessionVersion || 0 },
    process.env.JWT_SECRET,
    { expiresIn: '12h' }
  );

  // never return password
  res.json({
    token,
    user: {
      _id: user._id,
      email: user.email,
      name: user.name,
      role: user.role, duty: user.duty, mustChangePassword:!!(user.mustChangePassword || user.activationRequired || user.activationExpires),
      tenantId: user.tenantId,
      employeeId,                                              // ✅ returned to frontend
      modules: require('../utils/workforce').effectiveModules(user),// ✅ keep modules
    },
  });
};


const getMe = async (req, res) => {
  const u = await User.findById(req.user._id).lean();
  if (!u) return res.status(404).json({ message: 'User not found' });

  const emp = await Employee.findOne({ userId: u._id, tenantId: u.tenantId }).select('_id');
  const employeeId = emp ? emp._id : null;

  res.json({
    user: {
      _id: u._id,
      email: u.email,
      name: u.name,
      role: u.role, duty: u.duty, mustChangePassword:!!(u.mustChangePassword || u.activationRequired || u.activationExpires),
      tenantId: u.tenantId,
      employeeId,                                            // ✅ make it available on refresh
      modules: require('../utils/workforce').effectiveModules(u),
    },
  });
};

const getUsers = async (req, res) => {
  const { tenantId } = req.user;
  try {
    const users = await User.find({ tenantId }).select('name email');
    res.json(users);
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({ message: 'Server error' });
  }
};


module.exports = {
  validateLogin,
  login,
  getUsers,
  getMe,
};