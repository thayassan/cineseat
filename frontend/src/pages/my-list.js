// My List, pointer light and busy state
raw.myList=()=>{nav('list');const l=C.films.filter(f=>list.has(f.id));
 app.innerHTML='<h2>My List</h2>'+(l.length?'<div class="cards">'+l.map(f=>`<div class="saved">${card(f)}<button onclick="list.delete('${f.id}');myList();save(true)">Remove</button></div>`).join('')+'</div>':'<p>Nothing saved yet.</p><div class="row"><button class="main" onclick="movies()">Browse movies</button></div>');scrollTo(0,0)};
if(view.v=='myList'){restoring=true;myList();restoring=false}
addEventListener('pointermove',e=>{const b=e.target.closest?.('button');if(!b||e.pointerType!='mouse')return;const r=b.getBoundingClientRect();b.style.setProperty('--x',e.clientX-r.left+'px');b.style.setProperty('--y',e.clientY-r.top+'px');if(b.matches('.card2,.clip,.poster')){b.style.setProperty('--mx',e.clientX-r.left+'px');b.style.setProperty('--my',e.clientY-r.top+'px')}},{passive:true});
const send_=window.pay;window.pay=async()=>{const b=q('.bar .main');if(b){b.disabled=true;b.textContent='Confirming…'}await send_();if(b?.isConnected){b.disabled=false;b.textContent='Confirm (test booking)'}};
