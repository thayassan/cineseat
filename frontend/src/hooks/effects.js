// Dynamic effects: tint, auto feature, poster-to-page
const calm=matchMedia('(prefers-reduced-motion: reduce)').matches;let paused=calm,busyUntil=0,shown='';
function tint(){const st=q('.stage');if(!st){return}const f=C.films.find(f=>st.querySelector('h1').textContent==f.title);if(!f)return;const r=document.documentElement.style;r.setProperty('--accent',`hsl(${f.hue} 85% 72%)`);r.setProperty('--bg',`hsl(${f.hue} 24% 9%)`)}
function auto(){const st=q('.stage');if(!st||!q('.quick')||!q('.rail'))return;
 let bar=st.querySelector('.auto');if(!bar){bar=document.createElement('div');bar.className='auto';bar.innerHTML='<button></button><i></i>';st.querySelector('.rail').before(bar);bar.firstChild.onclick=()=>{paused=!paused;bar.remove();auto()}}
 bar.firstChild.textContent=paused?'Play slideshow':'Pause slideshow';bar.classList.toggle('run',!paused)}
function next(){const st=q('.stage'),rail=q('.rail');if(paused||document.hidden||!st||!rail||Date.now()<busyUntil||st.contains(document.activeElement))return;
 const i=C.films.findIndex(f=>f.title==st.querySelector('h1').textContent),f=C.films[(i+1)%C.films.length],x=rail.scrollLeft;
 const d=document.createElement('div');d.innerHTML=stage(f,`<button class="play" onclick="film('${f.id}')">▶ Book Tickets</button>${saveBtn(f)}`,`<div class="rail">${posters(C.films,'home',f.id)}</div>`);st.replaceWith(d.firstChild);q('.rail').scrollLeft=x;tint();auto()}
setInterval(next,6000);
for(const ev of ['pointerdown','pointermove','keydown'])addEventListener(ev,e=>{if(e.target.closest?.('.stage'))busyUntil=Date.now()+4000});
new MutationObserver(()=>{const t=q('.stage h1')?.textContent||'';if(t&&t!=shown){shown=t;tint()}if(q('.stage .rail')&&!q('.auto'))auto()}).observe(app,{childList:true,subtree:true});
tint();if(q('.stage .rail'))auto();
const openFilm=window.film;
window.film=id=>{if(restoring||calm||!document.startViewTransition)return openFilm(id);
 const src=[...app.querySelectorAll('.poster')].find(p=>p.getAttribute('onclick')==`film('${id}')`)||q('.stage');
 if(src)src.style.viewTransitionName='hero';
 document.startViewTransition(()=>{if(src)src.style.viewTransitionName='';openFilm(id);q('.stage').style.viewTransitionName='hero'}).finished.finally(()=>{const st=q('.stage');if(st)st.style.viewTransitionName=''})};
api('/api/catalog').then(r=>{if(!r.films)return;C.films.splice(0,C.films.length,...r.films);if(r.shows?.length){C.shows.splice(0,C.shows.length,...r.shows.map(s=>({id:s.id,time:s.time_label,hall:s.hall_id,film:s.film_id})))}if(r.halls?.length){Object.assign(C.halls,Object.fromEntries(r.halls.map(h=>[h.id,h.rows])))}
 if(['home','movies','film'].includes(view.v)){restoring=true;window[view.v](C.films.some(f=>f.id==view.a)?view.a:view.v=='film'?C.films[0].id:undefined);restoring=false}});
