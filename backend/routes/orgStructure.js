const router=require('express').Router();
const {authMiddleware,roleMiddleware}=require('../middlewares/auth');
const moduleMiddleware=require('../middlewares/moduleMiddleware');
const directory=require('../controllers/orgStructureController');
const Department=require('../models/Department');
const Designation=require('../models/Designation');
const Location=require('../models/Location');

router.use(authMiddleware,roleMiddleware(['Admin','HR']),moduleMiddleware(['OrgStructure']));
for(const Model of [Department,Designation,Location]){
  const path='/'+Model.modelName.toLowerCase()+'s';
  const {list,save,remove}=directory(Model);
  router.get(path,list);
  router.post(path,save);
  router.put(path+'/:id',save);
  router.delete(path+'/:id',remove);
}
module.exports=router;
