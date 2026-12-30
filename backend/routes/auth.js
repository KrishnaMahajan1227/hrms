const express = require('express');
const router = express.Router();
const { authMiddleware, roleMiddleware } = require('../middlewares/auth');
const {
  validateLogin,
  login,
  getUsers,
  getMe,
} = require('../controllers/authController');

const {passwordError}=require('../utils/password.js');
const limit=require('../middlewares/authLimit');
const User=require('../models/User');
router.post('/register',(_req,res)=>res.status(410).json({message:'Account activation has been removed. Sign in with your work email and password.'}));
router.post('/login',limit('login-network',300),limit('login-account',35,true),validateLogin,login);
router.get('/users', authMiddleware, roleMiddleware(['Admin', 'HR']), getUsers);
router.get('/me', authMiddleware, getMe);

router.post('/logout', authMiddleware, async (req, res) => {
  await require('../models/User').updateOne({ _id: req.user._id }, { $inc: { sessionVersion: 1 } });
  res.sendStatus(204);
});
router.post('/password', limit('password-change',30), authMiddleware, async (req, res) => {
  const { currentPassword, password } = req.body;
  if(typeof currentPassword!=='string' || !currentPassword) return res.status(400).json({message:'Enter your current password.'});
  const error=passwordError(password);
  if(error) return res.status(400).json({message:error});
  await require('mongoose').connection.transaction(async()=>{
    const account=await User.findById(req.user._id).select('+password');
    const fail=require('../utils/workforce').fail;
    if(!account || account.disabled || (account.sessionVersion || 0)!==(req.user.sessionVersion || 0)) fail(401,'Sign in again before changing your password.');
    if(password===currentPassword) fail(400,'Choose a password different from your current password.');
    if(!await account.comparePassword(currentPassword)) fail(400,'Current password is incorrect.');
    account.activationExpires=undefined;
    account.activationRequired=false;
    account.mustChangePassword=false;
    account.password=password;
    account.sessionVersion=(account.sessionVersion || 0)+1;
    await account.save();
  });
  res.sendStatus(204);
});
module.exports = router;