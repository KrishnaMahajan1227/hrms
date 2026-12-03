const mongoose = require('mongoose');
const {createHash}=require('node:crypto');
const schema=new mongoose.Schema({_id:String,count:Number,expiresAt:{type:Date,expires:0}});
const Window=mongoose.model('AuthWindow',schema);
module.exports = (name,max,byEmail=false) => async (req,res,next)=>{
  const duration=15*60*1000;
  const minute=Math.floor(Date.now()/duration);
  const key=byEmail ? String(req.body?.email || '').trim().toLowerCase() : req.ip;
  const id=createHash('sha256').update(name+'|'+minute+'|'+key).digest('hex');
  const update={$inc:{count:1},$setOnInsert:{expiresAt:new Date((minute+1)*duration)}};
  let row;
  try { row=await Window.findByIdAndUpdate(id,update,{upsert:true,new:true}); }
  catch(e){if(e.code!==11000)throw e;row=await Window.findByIdAndUpdate(id,{$inc:{count:1}},{new:true});}
  if(row.count>max) return res.set('Retry-After',String(Math.ceil(((minute+1)*duration-Date.now())/1000))).status(429).json({message:'Too many attempts. Please try again later.'});
  next();
};
