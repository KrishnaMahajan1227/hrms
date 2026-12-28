const mongoose = require('mongoose');
const jpeg = require('jpeg-js');
const { Settings, Capture, Evidence } = require('../models/PunchVerification');
const Attendance = require('../models/Attendance');
const Audit = require('../models/AuditLog');
const { fail, dayStart, managerScope } = require('../utils/workforce');
const { approvedLeave, checkWorkingDay } = require('../utils/attendancePolicy');

const initial = { revision:0, gps:false, selfie:false, fence:false, onExit:true, accuracy:100, retainDays:30, sites:[] };
const finite = (n,min,max) => Number.isFinite(n) && min<=n && n<=max;
const whole = (n,min,max) => Number.isInteger(n) && finite(n,min,max);
const point = p => p && finite(p.latitude,-90,90) && finite(p.longitude,-180,180);
const actions = ['punch-in','punch-out'];
const lifetime = 3 * 60 * 1000;

async function read(tenantId) {
  return await Settings.findOne({tenantId}).select('-_id -__v -tenantId -createdAt -updatedAt').lean() || initial;
}
async function getSettings(req,res) { res.json(await read(req.user.tenantId)); }
async function saveSettings(req,res) {
  const {tenantId,_id:userId} = req.user;
  const {revision,gps,selfie,fence,onExit,accuracy,retainDays,sites} = req.body || {};
  if (![gps,selfie,fence,onExit].every(v=>typeof v==='boolean') || !whole(revision,0,1e9) ||
      !whole(accuracy,10,500) || !whole(retainDays,1,90) || !Array.isArray(sites) || sites.length>25)
    fail(400,'Review the settings. GPS accuracy must be 10–500 m and retention 1–90 days.');
  if (fence && (!gps || !sites.length)) fail(400,'Enable GPS and add an office to use geofencing.');
  const names = new Set();
  const offices = sites.map(s=>{
    if (!point(s) || !whole(s.radius,25,10000) || typeof s.name!=='string' || !s.name.trim() ||
        s.name.length>80 || names.has(s.name.trim().toLowerCase()))
      fail(400,'Give each office a unique name, valid coordinates and a radius of 25–10,000 m.');
    names.add(s.name.trim().toLowerCase());
    return {name:s.name.trim(),latitude:s.latitude,longitude:s.longitude,radius:s.radius};
  });
  const next = {revision:revision+1,gps,selfie,fence,onExit,accuracy,retainDays,sites:offices};
  const stale = () => fail(409,'Settings changed. Reopen this window to load the latest version.');
  try {
    await mongoose.connection.transaction(async()=>{
      const doc = await Settings.findOneAndUpdate({tenantId, revision},{$set:next},{new:true, upsert:revision===0});
      if (!doc) stale();
      await Audit.create({tenantId,userId,action:'updated attendance verification',details:{
        revision:next.revision,gps,selfie,fence,onExit,accuracy,retainDays,officeCount:offices.length
      }});
    });
  } catch(e) { if (e.code===11000) stale(); throw e; }
  res.json(next);
}

function metres(a,b) {
  const rad = x=>x*Math.PI/180;
  const h = Math.sin(rad(b.latitude-a.latitude)/2)**2 +
    Math.cos(rad(a.latitude))*Math.cos(rad(b.latitude))*Math.sin(rad(b.longitude-a.longitude)/2)**2;
  return 12742000*Math.asin(Math.sqrt(Math.min(1,h)));
}

async function rules(user, action, day) {
  const { tenantId, employeeId } = user;
  let leave;
  if (action==='punch-in') leave=await checkWorkingDay(tenantId,employeeId,day);
  const cfg = await read(tenantId);
  if ((action==='punch-out' && !cfg.onExit) || (!cfg.gps && !cfg.selfie)) return null;
  if (action==='punch-out') leave=await approvedLeave(tenantId,employeeId,day);
  const remote = ['wfh','on-duty'].includes(leave?.leaveType) && !leave.isHalfDay;
  return {...cfg, exemption:cfg.fence && remote ? leave.leaveType : ''};
}
async function start(req,res) {
  const {tenantId,employeeId,_id:userId}=req.user;
  if(!employeeId) fail(403,'A linked employee profile is required.');
  const action=req.body?.action;
  if(!actions.includes(action)) fail(400,'Choose punch in or punch out.');
  const issued=new Date();
  let day=dayStart(issued);
  if(action==='punch-out'){
    const open=await Attendance.findOne({tenantId,employeeId,clockOut:null,
      clockIn:{$gte:new Date(+issued-86400000),$lte:issued}}).select('date').sort({clockIn:-1}).lean();
    if(!open) fail(409,'No open punch. Refresh your attendance.');
    day=open.date;
  }
  const cfg=await rules(req.user,action,day);
  if(!cfg) return res.json({required:false});
  const {revision,gps,selfie,accuracy,retainDays,fence,exemption}=cfg;
  const expiresAt=new Date(+issued+lifetime);
  const capture=await Capture.create({tenantId,employeeId,userId,action,revision,day,issued,expiresAt});
  res.json({required:true, captureId:capture._id, gps,selfie,accuracy,retainDays,fence,exemption,expiresAt,
    sites:fence&&!exemption?cfg.sites:[]});
}

// Limit decoded memory and pixel count. Re-encode so EXIF and non-image bytes never persist.
function cleanPhoto(b64) {
  const invalid=()=>fail(400,'Take a new selfie using the camera.');
  if(typeof b64!=='string'||b64.length>300000||!(/^[A-Za-z0-9+/]+={0,2}$/.test(b64))) invalid();
  const raw=Buffer.from(b64,'base64');
  if(raw.length<128 || raw.readUInt16BE(0)!==0xffd8 || raw.readUInt16BE(raw.length-2)!==0xffd9) invalid();
  try {
    const image=jpeg.decode(raw,{maxResolutionInMP:0.3,maxMemoryUsageInMB:20,tolerantDecoding:false});
    if(image.width!==480||image.height!==480) invalid();
    return jpeg.encode({data:image.data,width:480,height:480},80).data;
  } catch { invalid(); }
}

// Called inside the punch transaction, after locking the employee's schedule.
async function verify(req, action, day, now) {
  const cfg=await rules(req.user,action,day);
  const body=req.body || {};
  if (!cfg) {
    if (body.captureId) fail(409,'Attendance rules changed. Start the punch again.');
    return null;
  }
  const {tenantId,employeeId,_id:userId}=req.user;
  const expired=()=>fail(409,'Verification expired or settings changed. Start the punch again.');
  if(typeof body.captureId!=='string' || !mongoose.isObjectIdOrHexString(body.captureId)) expired();
  const ticket=await Capture.findOneAndDelete({_id:body.captureId,tenantId,employeeId,userId,action,day,
    revision:cfg.revision,expiresAt:{$gt:now}});
  if(!ticket) expired();
  const proof={tenantId,employeeId,action,at:now,revision:cfg.revision,
    expiresAt:new Date(+now+cfg.retainDays*86400000),exemption:cfg.exemption};
  if(cfg.gps){
    const p=body.position;
    if(!point(p) || !Number.isFinite(p.accuracy) || p.accuracy<=0 ||
       !finite(p.timestamp,Math.max(+ticket.issued-15000,+now-90000),+now+15000))
      fail(400,'A fresh GPS reading is required. Check the device clock and refresh location.');
    if(p.accuracy>cfg.accuracy) fail(400,'GPS is imprecise. Enable precise location and refresh.');
    Object.assign(proof,{latitude:p.latitude,longitude:p.longitude,accuracy:p.accuracy,locatedAt:new Date(p.timestamp)});
    if(cfg.fence && !cfg.exemption){
      const hit=cfg.sites.map(s=>({...s,distance:metres(s,p)}))
        .filter(s=>s.distance<=s.radius && p.accuracy<=s.radius).sort((a,b)=>a.distance-b.distance)[0];
      if(!hit) fail(403,'Outside the allowed office area or GPS accuracy exceeds its radius. Refresh your location.');
      Object.assign(proof,{site:hit.name,distance:Math.round(hit.distance),radius:hit.radius});
    }
  }
  if(cfg.selfie) proof.photo=cleanPhoto(body.selfie);
  return proof;
}
async function store(att,proof) {
  if(!proof) return;
  await Evidence.findOneAndReplace({tenantId:att.tenantId,attendanceId:att._id,action:proof.action},
    {...proof,attendanceId:att._id},{upsert:true});
  if (!att.verifiedUntil || proof.expiresAt>att.verifiedUntil) att.verifiedUntil=proof.expiresAt;
}
async function view(req,res) {
  const {tenantId,employeeId,role,_id:userId}=req.user;
  const id=req.params.id;
  if(!mongoose.isObjectIdOrHexString(id)) fail(400,'Invalid record.');
  const scope=role==='Employee'?{employeeId}:await managerScope(req.user,true);
  const att=await Attendance.findOne({_id:id,tenantId,...scope}).select('employeeId').lean();
  if(!att) fail(404,'Record unavailable.');
  const proofs=await Evidence.find({tenantId,employeeId:att.employeeId,attendanceId:id,expiresAt:{$gt:new Date()}})
    .select('+photo').sort({at:1});
  if(!proofs.length) fail(404,'Verification details have expired or are unavailable.');
  if(String(employeeId)!==String(att.employeeId))
    await Audit.create({tenantId,userId,action:'viewed attendance verification',details:{attendanceId:id}});
  res.json(proofs.map(p=>({action:p.action,at:p.at,latitude:p.latitude,longitude:p.longitude,accuracy:p.accuracy,
    site:p.site,radius:p.radius,distance:p.distance,exemption:p.exemption,expiresAt:p.expiresAt,
    selfie:p.photo?.toString('base64')})));
}
module.exports={getSettings,saveSettings,start,verify,store,view};
