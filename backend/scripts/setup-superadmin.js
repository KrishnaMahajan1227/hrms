const {passwordError,passwordHint}=require('../../shared/password.mjs');
require('dotenv').config({quiet:true});
const mongoose=require('mongoose');
const readline=require('node:readline/promises');
const {Writable}=require('node:stream');
const User=require('../models/User');
const {ownerEmail,initializeCompanies}=require('../utils/platform');
async function run(){
  if(!process.env.MONGO_URI) throw new Error('Set MONGO_URI in backend/.env first.');
  await mongoose.connect(process.env.MONGO_URI,{serverSelectionTimeoutMS:10000});
  const topology = await mongoose.connection.db.admin().command({hello:1});
  if (!topology.setName && topology.msg!=='isdbgrid') throw new Error('The configured MongoDB server is standalone. Use a replica set or Atlas connection in backend/.env. Setup instructions are in README.md.');
  await User.init();
  const existing=await User.findOne({role:'Superadmin',email:ownerEmail});
  const reset=process.argv.includes('--reset-password');
  if(existing && !reset){console.log('The platform account already exists. Use the common sign-in page.');return;}
  if(!process.env.SUPERADMIN_INITIAL_PASSWORD){
    if(!process.stdin.isTTY) throw new Error('Use an interactive terminal or set SUPERADMIN_INITIAL_PASSWORD.');
    const quiet=new Writable({write(_data,_encoding,done){done();}});
    const input=readline.createInterface({input:process.stdin,output:quiet,terminal:true});
    try {
      console.log(passwordHint);
      while (!process.env.SUPERADMIN_INITIAL_PASSWORD) {
        process.stdout.write('Superadmin setup password (hidden): ');
        const value=await input.question('');
        const error=passwordError(value);
        if (error) console.log('\n'+error);
        else process.env.SUPERADMIN_INITIAL_PASSWORD=value;
      }
    }finally{input.close();process.stdout.write('\n');}
  }
  if(!process.env.SUPERADMIN_INITIAL_PASSWORD) throw new Error('A password is required.');
  if(existing && reset){
    const pass=process.env.SUPERADMIN_INITIAL_PASSWORD;
    const error=passwordError(pass);
    if(error) throw new Error(error);
    existing.password=pass;existing.mustChangePassword=true;existing.sessionVersion++;await existing.save();
    console.log('Platform password reset. Existing sessions were revoked.');return;
  }
  await initializeCompanies();
  console.log('Superadmin provisioned for '+ownerEmail+'. Sign in and choose a private password.');
}
run().catch(e=>{console.error(e.name==='MongooseServerSelectionError'?'Cannot reach the configured MongoDB replica set. Check that it is running, that your IP is permitted and that MONGO_URI in backend/.env is correct.':e.code===18?'MongoDB authentication failed. Check the database credentials in backend/.env.':e.name==='Error'?e.message:'Could not initialize the platform account ('+e.name+').');process.exitCode=1;}).finally(()=>mongoose.disconnect());
