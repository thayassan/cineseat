// Current films and posters from TMDB. Set TMDB_KEY to your v3 API key.
const API='https://api.themoviedb.org/3',IMG='https://image.tmdb.org/t/p/';
const clean=t=>String(t||'').replace(/[<>"'`$\\]/g,c=>c=="'"?'’':'');
async function get(path,key){
 const r=await fetch(API+path+(path.includes('?')?'&':'?')+'api_key='+encodeURIComponent(key),{signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw new Error('TMDB replied '+r.status);
 return r.json();
}
module.exports=async key=>{
 const list=(await get('/movie/now_playing?language=en-US&page=1',key)).results
  .filter(m=>m.poster_path&&m.backdrop_path&&['en','ta','si'].includes(m.original_language)).slice(0,8);
 const names=new Intl.DisplayNames(['en'],{type:'language'});
 return Promise.all(list.map(async(m,i)=>{
  const d=await get('/movie/'+m.id+'?append_to_response=credits,videos',key);
  const run=d.runtime?Math.floor(d.runtime/60)+'h '+String(d.runtime%60).padStart(2,'0')+'m':'Not listed';
  return{id:'tm'+m.id,title:clean(d.title),about:clean(d.overview),hue:(i*47)%360,runtime:run,
   cast:clean((d.credits?.cast||[]).slice(0,3).map(c=>c.name).join(', '))||'Not listed',
   meta:[String(d.release_date||'').slice(0,4),names.of(d.original_language),clean(d.genres?.[0]?.name||'Film'),run].join(' • '),
   score:Math.round((d.vote_average||0)*10),trailer:(d.videos?.results||[]).find(v=>v.site=='YouTube'&&v.type=='Trailer'&&/^[\w-]+$/.test(v.key))?.key||'',
   image:IMG+'w1280'+d.backdrop_path,poster:IMG+'w500'+d.poster_path};
 }));
};
