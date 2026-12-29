// Remember progress across refresh and the browser Back button
let view={v:'home'},restoring=false;
function save(replace){if(location.pathname.startsWith('/admin'))return;const st={...view,S};try{history[replace?'replaceState':'pushState'](st,'');sessionStorage.setItem('cs2',JSON.stringify({st,last,list:[...list]}))}catch{}}
const raw={account,home,film,movies,myList,lastTicket,draw,details,pay};
const track=(name,v)=>window[name]=(...a)=>{if(!restoring&&(v==='account'||v==='home'))history.pushState(null,'',v==='account'?'/account':'/');raw[name](...a);const same=view.v==v;view={v,a:a[0]};if(!restoring)save(same)};
track('account','account');track('home','home');track('film','film');track('movies','movies');track('myList','myList');track('lastTicket','lastTicket');track('draw','draw');track('details','details');
window.pay=async()=>{const before=last;await raw.pay();if(last!==before){view={v:'lastTicket'};S=null;save(true)}};
async function restore(st){restoring=true;S=st.S;
 if((st.v=='draw'||st.v=='details')&&S){S.taken=(await api('/api/taken?show='+encodeURIComponent(S.show))).taken;const n=S.seats.length;S.seats=S.seats.filter(i=>!S.taken.includes(i));window[S.seats.length<n?'draw':st.v]()}
 else window[['draw','details'].includes(st.v)?'home':st.v](st.a);
 restoring=false;save(true)}
addEventListener('popstate',e=>location.pathname==='/'&&e.state&&restore(e.state));
app.addEventListener('input',()=>save(true));app.addEventListener('click',()=>setTimeout(()=>save(true)));
let kept;try{kept=JSON.parse(sessionStorage.getItem('cs2'))}catch{}
function catalogueLoading(){app.innerHTML='<section class="catalogue-loading" aria-live="polite"><div class="loading-hero"></div><div class="loading-row"><i></i><i></i><i></i><i></i></div><p>Loading films…</p></section>'}
if(location.pathname==='/'){if(kept){last=kept.last;kept.list.forEach(i=>list.add(i));catalogueLoading();catalogReady.then(()=>restore(kept.st)).catch(()=>{app.innerHTML='<section class="catalogue-error"><h1>Unable to load films</h1><p>Please check your connection and try again.</p><button class="play" onclick="location.reload()">Try again</button></section>'})}else{catalogueLoading();catalogReady.then(()=>{home();save(true)}).catch(()=>{app.innerHTML='<section class="catalogue-error"><h1>Unable to load films</h1><p>Please check your connection and try again.</p><button class="play" onclick="location.reload()">Try again</button></section>'})}}
