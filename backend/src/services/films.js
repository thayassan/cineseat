const catalog=require('../models/catalog'),tmdb=require('./tmdb');
let live=false;
// Keep the curated catalogue usable while TMDB is unavailable or still loading.
exports.list=()=>catalog.films;
exports.start=key=>{if(!key)return;const load=async()=>{
 try{const f=await tmdb(key);if(f.length){catalog.films.splice(0,catalog.films.length,...f);live=true;console.log('Loaded '+f.length+' current films')}}
 catch(e){console.log('Could not load films:',/^TMDB replied \d+$/.test(e.message)?e.message:'network error')}};
 load();setInterval(load,6*3600*1000).unref()};
