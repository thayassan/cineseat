const crypto=require('crypto'),{HttpError}=require('../utils/respond'),valid=require('../validators');
const WEEK=7*864e5,own=(o,k)=>Object.hasOwn(o,k)?o[k]:undefined;
module.exports=store=>{const db=store.data;return{
 requestCode(body){const email=valid.email(body.email),old=own(db.codes,email),now=Date.now();
  if(old&&now-old.at<30000)throw new HttpError(429,'Wait 30 seconds before asking again.');
  const code=String(crypto.randomInt(100000,1000000));db.codes[email]={code,at:now,tries:0};store.save();return code},
 verify(body){const email=valid.email(body.email),c=own(db.codes,email);
  if(!c||Date.now()-c.at>300000||++c.tries>5){store.save();throw new HttpError(400,'Code expired. Ask for a new one.')}
  if(c.code!==String(body.code)){store.save();throw new HttpError(400,'Wrong code.')}
  delete db.codes[email];if(!own(db.users,email))db.users[email]={name:'',mobile:''};
  for(const k in db.sessions)if(!(db.sessions[k].exp>Date.now()))delete db.sessions[k];
  const id=crypto.randomBytes(24).toString('hex');db.sessions[id]={email,exp:Date.now()+WEEK};store.save();return id},
 profile:who=>({email:who,...db.users[who],bookings:db.bookings.filter(b=>b.email===who)}),
 update(who,b){db.users[who]={name:String(b.name||'').slice(0,60),mobile:String(b.mobile||'').slice(0,15)};store.save()},
 logout(id){delete db.sessions[id];store.save()},
 remove(who){delete db.users[who];db.bookings=db.bookings.filter(b=>b.email!==who);for(const k in db.sessions)if(db.sessions[k].email===who)delete db.sessions[k];store.save()},
 record(who,booking){db.bookings.push({...booking,email:who});store.save()}
}};
