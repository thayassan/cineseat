const {HttpError}=require('../utils/respond');
const tokenOf=req=>(/(?:^|; )sid=([^;]+)/.exec(req.headers.cookie||'')||[])[1];
const sidOf=req=>(/(?:^|; )sid=([a-f0-9]{48})/.exec(req.headers.cookie||'')||[])[1];
const userOf=(db,req)=>{const id=sidOf(req),s=id&&Object.hasOwn(db.sessions,id)?db.sessions[id]:null;return s&&s.exp>Date.now()?s.email:null};
const requireAuth=(db,req)=>{const who=userOf(db,req);if(!who)throw new HttpError(401,'Please sign in.',{signedOut:true});return who};
module.exports={sidOf,userOf,requireAuth};
module.exports.tokenOf=tokenOf;
