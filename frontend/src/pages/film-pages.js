const ratesFor=id=>{const prices=C.rates[C.shows.find(s=>s.id===id)?.hall]||C.prices;return {...prices,W:prices.S}};
function seatButtons(map,rows,chosen,taken,handle){
 return map.map(s=>`<button type="button" title="${s.id}" data-seat="${s.id}" aria-label="Seat ${s.id}${s.type==='W'?', wheelchair space':''}" aria-pressed="${chosen.includes(s.id)}" class="${s.type} ${chosen.includes(s.id)?'sel':taken.includes(s.id)?'red':''}" style="grid-area:${rows.length-s.row}/${s.col+1}" ${taken.includes(s.id)?'disabled':''} ${handle?`onclick="toggle('${s.id}')"`:''}>${s.type==='W'?'♿':s.id}</button>`).join('')
}
const list=new Set();let last='';
const info={monsoon:['2h 08m','Nadee Perera, Ruwan Silva'],saltline:['1h 56m','Kavin Raj, Meera Nathan'],orbit:['2h 21m','Ava Cole, Idris Lane'],mango:['2h 02m','Riya Sen, Arjun Mehta']};
const nav=n=>document.querySelectorAll('nav [data-n]').forEach(b=>b.classList.toggle('on',b.dataset.n==n));
const stage=(f,buttons,extra)=>`<section class="stage" style="${bg(f)}"><div class="ghost" aria-hidden="true">${f.title}</div><h1>${f.title}</h1><p>${f.about}</p><dl><dt>Runtime</dt><dd>${f.runtime||info[f.id]?.[0]}</dd><dt>Starring</dt><dd>${f.cast||info[f.id]?.[1]}</dd></dl><div class="row">${buttons}</div><p class="note" role="status"></p>${extra}</section>`;
const saveBtn=f=>`<button onclick="list.has('${f.id}')?list.delete('${f.id}'):list.add('${f.id}');this.textContent=list.has('${f.id}')?'✓ In My List':'+ My List'">${list.has(f.id)?'✓ In My List':'+ My List'}</button>`;
const trailer='';
const posters=(films,go,sel)=>films.map(f=>`<button class="poster ${f.id==sel?'sel':''}" style="${bg(f.poster?{...f,image:f.poster}:f)}" aria-pressed="${f.id==sel}" onclick="${go}('${f.id}')"><span>${f.title}</span></button>`).join('');
const reminders=new Set();
function remind(b,t){reminders.has(t)?reminders.delete(t):reminders.add(t);b.textContent=reminders.has(t)?'✓ Reminder saved':'Remind me'}
const soon=[['Avengers: Secret Wars','17 December 2027',265]];
const offers=[['Student Tuesday','20% off with a student ID.'],['Family Pack','Two adults and two children, one saving.'],['Bank Card Days','Discounts on selected cards.']];
const homeMore=()=>`<h2>Quick booking</h2><p><span data-cinema>${esc(C.cinema||'CineSeat')}</span> • Today</p><div class="row quick"><select id="qt" aria-label="Time">${C.shows.map(s=>`<option value="${s.id}">${esc(C.films.find(x=>x.id===s.film)?.title)} · ${s.time}</option>`).join('')}</select><button class="play" onclick="pick(C.films[0].id,q('#qt').value)" ${C.shows.length?'':'disabled'}>${C.shows.length?'Find seats':'No shows today'}</button></div>
<h2>Coming Soon</h2><div class="tiles">${soon.map(([t,d,u])=>`<article style="--u:${u}"><b>${t}</b><p>From ${d}</p><button onclick="remind(this,'${t}')">${reminders.has(t)?'✓ Reminder saved':'Remind me'}</button></article>`).join('')}</div>
<h2>Offers</h2><p>Sample offers, not applied at checkout.</p><div class="tiles">${offers.map(([t,d],i)=>`<article style="--u:${[45,350,190][i]}"><b>${t}</b><p>${d}</p></article>`).join('')}</div>
<footer><b>CineSeat</b><p><a href="/help">Help</a> · <a href="/terms">Terms</a> · <a href="/privacy">Privacy</a> · <a href="/refund-policy">Refund policy</a></p><p><span data-cinema>${esc(C.cinema||'CineSeat')}</span></p><p class="tmdb-credit"><img src="https://www.themoviedb.org/assets/2/v4/logos/var_1.svg" alt="TMDB logo" loading="lazy">This product uses the TMDB API but is not endorsed or certified by TMDB.</p><p>CineSeat is a student demo for booking cinema seats online.</p></footer>`;
function home(id=C.films[0].id){const f=C.films.find(f=>f.id==id),x=q('.rail')?.scrollLeft||0;nav('home');
 app.innerHTML=stage(f,`<button class="play" onclick="film('${id}')">▶ Book Tickets</button>${trailer}${saveBtn(f)}`,`<div class="rail">${posters(C.films,'home',id)}</div>`)+homeMore();q('.rail').scrollLeft=x}
function film(id){const f=C.films.find(f=>f.id==id);nav('movies');
 app.innerHTML=stage(f,trailer+saveBtn(f),'<h2>Showtimes today</h2><div class="row">'+C.shows.map(s=>`<button class="play" onclick="pick('${id}','${s.id}')">${s.time}<small data-left="${s.id}">From LKR 1,100</small></button>`).join('')+'</div>')+'<h2>More Like This</h2><div class="shelf">'+posters(C.films.filter(x=>x.id!=id),'film')+'</div>';scrollTo(0,0);
C.shows.forEach(async s=>{const t=(await api('/api/taken?show='+encodeURIComponent(s.id))).taken,el=q(`[data-left="${s.id}"]`);if(el)el.textContent=`${C.seats(s.hall).length-t.length} seats • from LKR 1,100`});
}
function shelf(title,films){app.innerHTML=`<h2>${title}</h2>`+(films.length?`<div class="shelf">${posters(films,'film')}</div>`:'<p>Nothing saved yet. Add a film with “+ My List”.</p>');scrollTo(0,0)}
const part=(f,i)=>f.meta.split(' • ')[i];
const options=i=>[...new Set(C.films.map(f=>part(f,i)))].map(v=>`<option>${v}</option>`).join('');
function movies(){nav('movies');app.innerHTML=`<h2>All movies</h2><div class="row quick"><input id="find" type="search" aria-label="Search films" placeholder="Search films" oninput="filter()"><select id="lang" aria-label="Language" onchange="filter()"><option value="">All languages</option>${options(1)}</select><select id="genre" aria-label="Genre" onchange="filter()"><option value="">All genres</option>${options(2)}</select></div><p id="count" role="status"></p><div class="shelf"></div>`;filter();scrollTo(0,0)}
function filter(){const t=q('#find').value.trim().toLowerCase(),l=q('#lang').value,g=q('#genre').value,r=C.films.filter(f=>f.title.toLowerCase().includes(t)&&(!l||part(f,1)==l)&&(!g||part(f,2)==g));q('.shelf').innerHTML=posters(r,'film');q('#count').textContent=r.length?r.length+' film(s)':'No films match. Try a different search.'}
function myList(){nav('list');shelf('My List',C.films.filter(f=>list.has(f.id)))}
function lastTicket(){return ticketPage(true)}
async function pick(f,s){if(!s)return;if(C.shows.find(x=>x.id===s)?.film)f=C.shows.find(x=>x.id===s).film;S={film:f,show:s,adult:2,child:0,seats:[],email:''};const availability=await api('/api/taken?show='+encodeURIComponent(s));if(availability.error)return staticPage('Seat availability unavailable','<a href="/movies">Browse films</a>');S.taken=availability.taken;save(true);draw();scrollTo(0,0)}
function count(k,d){const n=S[k]+d;if(n<0||S.adult+S.child+d>8||S.adult+S.child+d<1)return;S[k]=n;S.seats.length=Math.min(S.seats.length,S.adult+S.child);draw()}
function toggle(id){const i=S.seats.indexOf(id);if(i>=0)S.seats.splice(i,1);else if(S.seats.length<S.adult+S.child)S.seats.push(id);draw()}
function draw(){const show=C.shows.find(s=>s.id==S.show),map=C.seats(show.hall),need=S.adult+S.child;
 const total=S.seats.reduce((t,id,i)=>t+ratesFor(S.show)[map.find(s=>s.id==id).type][i<S.adult?'adult':'child'],0);
 const x=q('.map')?.scrollLeft||0;
 app.innerHTML=steps(1,`film('${S.film}')`)+`<h2>Choose your seats • ${show.time}</h2>`+'<div class="counts glass">'+['adult','child'].map(k=>`<div><span>${k=='adult'?'Adults':'Children'}<small>LKR ${ratesFor(S.show).S[k].toLocaleString()} / ${ratesFor(S.show).P[k].toLocaleString()}</small></span><button aria-label="Fewer ${k}" onclick="count('${k}',-1)">−</button><b>${S[k]}</b><button aria-label="More ${k}" onclick="count('${k}',1)">+</button></div>`).join('')+'</div>'+
 `<div class="row"><button onclick="best()">Pick best seats for me</button></div><p class="key"><span><i style="--k:#38e1ff;--b:transparent"></i>Standard</span><span><i style="--k:#ffb13b;--b:transparent"></i>Premium</span><span><i style="--k:#ff4fa3;--b:#ff4fa3"></i>Selected</span><span><i style="--k:#4a4d57;--b:#4a4d57"></i>Booked</span><span>♿ Wheelchair</span></p><div class="map"><div class="seats">`+
 seatButtons(map,C.halls[show.hall],S.seats,S.taken,true)+
 `</div></div><div class="screen">SCREEN</div>`+bar(total,need,'details()','Continue',S.seats.length==need);
 q('.map').scrollLeft=x}
const bar=(total,need,go,label,ok)=>`<div class="bar"><button onclick="${go=='details()'?'film(S.film)':'draw()'}">‹ Back</button><div class="sum">${S.seats.length} of ${need} seats ${S.seats.join(', ')}<br><b>LKR ${total.toLocaleString()}</b></div><button class="main" ${ok?'':'disabled'} onclick="${go}">${ok?label:`Choose ${need-S.seats.length} more seat${need-S.seats.length>1?'s':''}`}</button></div>`;
function details(){const map=C.seats(C.shows.find(s=>s.id==S.show).hall);
 const total=S.seats.reduce((t,id,i)=>t+ratesFor(S.show)[map.find(s=>s.id==id).type][i<S.adult?'adult':'child'],0);
 app.innerHTML=steps(2,'draw()')+`<h2>Your details</h2><p>${C.films.find(f=>f.id==S.film).title} • ${C.shows.find(s=>s.id==S.show).time}</p><div class="breakdown glass">${S.seats.map((id,i)=>`<div><span>${id} • ${i<S.adult?'Adult':'Child'}</span><span>LKR ${ratesFor(S.show)[map.find(s=>s.id==id).type][i<S.adult?'adult':'child'].toLocaleString()}</span></div>`).join('')}<div><span>Booking fee</span><span>LKR 0</span></div><div><b>Total</b><b>LKR ${total.toLocaleString()}</b></div></div><p>This test booking uses your signed-in email. No payment will be taken.</p><p id="err" role="alert"></p>`+bar(total,S.adult+S.child,'pay()','Confirm (test booking)',true);
 scrollTo(0,0)}
async function pay(){
 const selection=S;
 const r=await api('/api/book',{film:S.film,show:S.show,adult:S.adult,child:S.child,seats:S.seats,email:S.email});
 if(S!==selection||routePath()!=='/checkout')return;
 if(r.status===401){sessionStorage.setItem('continue-checkout','yes');account();return}
 if(r.status===409)return checkoutPage();
 if(r.error){q('#err').textContent=r.error;return}
 sessionStorage.setItem('booking-result',r.code);
 sessionStorage.removeItem('continue-checkout');
 S=null;view={v:'lastTicket'};history.replaceState({},'','/booking/result');save();
 return ticketPage(true);
}
const seen=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('is-visible');seen.unobserve(e.target)}}),{threshold:.12,rootMargin:'0px 0px -6%'});
new MutationObserver(()=>app.querySelectorAll('.shelf .poster,.cards .card2,.scroll .clip').forEach((c,i)=>{if(!c.dataset.s){c.dataset.s=1;c.style.setProperty('--reveal-delay',Math.min(i*55,275)+'ms');seen.observe(c)}})).observe(app,{childList:true,subtree:true});
addEventListener('scroll',()=>document.querySelector('nav').classList.toggle('solid',scrollY>40),{passive:true});
addEventListener('pointerdown',e=>{const b=e.target.closest('button');if(!b||b.disabled)return;const r=b.getBoundingClientRect(),s=document.createElement('span');s.className='ripple';s.style.left=e.clientX-r.left+'px';s.style.top=e.clientY-r.top+'px';b.append(s);setTimeout(()=>s.remove(),500)});
