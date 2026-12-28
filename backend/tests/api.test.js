const test=require('node:test'),assert=require('node:assert'),app=require('../src/app'),loadEnv=require('../src/config/env');
const cfg=loadEnv({...process.env,NODE_ENV:'test'});
test('API boundary: health, CORS, auth and admin protection',async t=>{
 const server=app(cfg).listen(0);t.after(()=>server.close());
 const base='http://localhost:'+server.address().port,origin='http://localhost:5173';
 const call=async(path,body,headers={})=>{const r=await fetch(base+path,body?{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(body)}:{headers:{Origin:origin,...headers}});return{status:r.status,cors:r.headers.get('access-control-allow-origin'),json:await r.json()}};
 assert.equal((await call('/api/health')).json.data.status,'ok');
 assert.equal((await call('/api/health',null,{Origin:'https://evil.example'})).cors,null);
 assert.equal((await call('/api/book',{film:'king',show:'1830',adult:1,child:0,seats:['B1'],email:'a@b.lk'})).status,401);
 assert.equal((await call('/api/admin/access')).status,401);
});
test('production settings are validated',()=>{
 assert.throws(()=>loadEnv({NODE_ENV:'production'}));
 assert.throws(()=>loadEnv({NODE_ENV:'production',FRONTEND_ORIGINS:'*'}));
 assert.throws(()=>loadEnv({TMDB_KEY:'wrong'}));
});
