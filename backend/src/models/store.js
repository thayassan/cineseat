const fs=require('fs'),path=require('path');
module.exports=(dir,name,empty)=>{
 fs.mkdirSync(dir,{recursive:true});const file=path.join(dir,name);let data=empty;
 if(fs.existsSync(file)){try{data=JSON.parse(fs.readFileSync(file,'utf8'))}catch{throw new Error(name+' is damaged. Restore it from a backup.')}}
 return{data,save(){fs.writeFileSync(file+'.tmp',JSON.stringify(data),{mode:0o600});fs.renameSync(file+'.tmp',file)}};
};
