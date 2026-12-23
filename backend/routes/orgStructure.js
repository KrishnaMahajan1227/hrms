const router=require('express').Router();
const mongoose=require('mongoose');
const Company=require('../models/Company');
const Audit=require('../models/AuditLog');
const {fail}=require('../utils/workforce');
const {validWeeklyOffs}=require('../utils/weeklyOff');
const {authMiddleware,roleMiddleware}=require('../middlewares/auth');
const moduleMiddleware=require('../middlewares/moduleMiddleware');
const directory=require('../controllers/orgStructureController');
const Department=require('../models/Department');
const Designation=require('../models/Designation');
const Location=require('../models/Location');

router.use(authMiddleware,roleMiddleware(['Admin','HR']),moduleMiddleware(['OrgStructure']));
// Working week of the signed-in company only. The tenant comes from the session.
router.get('/working-week',(req,res)=>res.json({weeklyOffs:req.user.weeklyOffs}));
router.put('/working-week',async(req,res)=>{
  const {weeklyOffs}=req.body||{};
  if(!validWeeklyOffs(weeklyOffs)) fail(400,'Choose weekly off days and keep at least one working day.');
  const days=[...weeklyOffs].sort();
  const {tenantId,_id:userId}=req.user;
  await mongoose.connection.transaction(async session=>{
    const saved=await Company.updateOne({tenantId},{$set:{weeklyOffs:days}},{session});
    if(!saved.matchedCount) fail(404,'Company not found');
    await Audit.create([{tenantId,userId,action:'updated working week',details:{from:req.user.weeklyOffs,to:days}}],{session});
  });
  res.json({weeklyOffs:days});
});
for(const Model of [Department,Designation,Location]){
  const path='/'+Model.modelName.toLowerCase()+'s';
  const {list,save,remove}=directory(Model);
  router.get(path,list);
  router.post(path,save);
  router.put(path+'/:id',save);
  router.delete(path+'/:id',remove);
}
module.exports=router;
