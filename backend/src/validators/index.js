const {HttpError}=require('../utils/respond');
const EMAIL=/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;
exports.email=v=>{const e=String(v||'').trim().toLowerCase();if(e.length>100||!EMAIL.test(e))throw new HttpError(400,'Enter a valid email.');return e};
exports.seatKey=v=>{if(!/^[a-z0-9]{1,20}-\d{4}-\d{4}-\d{2}-\d{2}$/.test(v||''))throw new HttpError(400,'Bad show.');return v};
