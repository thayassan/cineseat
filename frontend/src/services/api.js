const C=window.core,app=document.getElementById('app');let S;const demo=false;
const q=s=>app.querySelector(s);
const API=window.APP_CONFIG.API_URL.replace(/\/$/,'');
// Returns the data on success, or {error}. The server sends {success,data,error}.
async function api(url,body){
 try{const r=await fetch(API+url,{credentials:'include',...(body&&{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
  const j=await r.json();return j.success?j.data:{taken:[],...j.data,error:j.error}}
 catch{return{error:'Cannot reach the server. Please try again.',taken:[],films:null}}
}
