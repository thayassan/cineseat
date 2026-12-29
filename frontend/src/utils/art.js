// Original placeholder art. To use your own, set image:'https://...' on a film in core.js
const shapes={doomsday:'<path fill="#b7ff9a" d="M520 20l-90 200h70l-60 210 180-260h-80l70-150z"/><path fill="#07140b" d="M0 450V330l110-60 90 70 120-40 140 90 160-60 180 50v70z"/>',
dune3:'<circle cx="560" cy="190" r="90" fill="#ffe2a8"/><path fill="#b8702c" d="M0 330q200-110 420 0t380-20v140H0z"/><path fill="#5a2f12" d="M0 400q240-90 480 0t320-30v80H0z"/>',
jumanji:'<g fill="#3fae5a"><path d="M800 0q-260 30-280 230q190 0 280-230M800 450q-40-230-260-200q40 170 260 200"/></g><path fill="none" stroke="#ffd35a" stroke-width="14" d="M430 140l70 70-70 70-70-70z"/>',
king:'<path fill="#ffcc55" d="M430 300V150l65 70 55-110 55 110 65-70v150z"/><path fill="#ffcc55" d="M430 320h240v30H430z"/>'};
const art=f=>f.image||'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450"><rect width="800" height="450" fill="hsl(${f.hue},55%,30%)"/>${shapes[f.id]}</svg>`);
const bg=f=>`--art:url('${art(f)}')`;
const imageAttrs=f=>`src="${f.poster||art(f)}" alt="${String(f.title||'Film poster').replace(/"/g,'&quot;')} poster" loading="lazy" onerror="this.onerror=null;this.src='${art(f)}'"`;
const steps=(n,back)=>`<div class="steps"><button onclick="${back}">‹ Back</button>`+['Showtime','Seats','Details','Ticket'].map((t,i)=>`<span class="${i==n?'on':''}" ${i==n?'aria-current="step"':''}>${i+1}. ${t}</span>`).join('')+'</div>';
const hero=(f,extra)=>`<section class="hero" style="${bg(f)}"><h1>${f.title}</h1><p>${f.meta.replaceAll('•','&nbsp;•&nbsp;')}</p><div class="row">${extra}</div></section>`;
const wheel=id=>id=='A1'||id=='A2';
function best(){const need=S.adult+S.child,hall=C.shows.find(s=>s.id==S.show).hall,map=C.seats(hall),mid=(C.halls[hall][0].length-1)/2;let pickd=null,score=1e9;
 map.forEach((s,i)=>{const g=map.slice(i,i+need);if(g.length<need||g.some((x,j)=>x.row!=s.row||x.col!=s.col+j||S.taken.includes(x.id)||wheel(x.id)))return;const v=Math.abs(s.col+(need-1)/2-mid)+Math.abs(s.row-1.5)*2;if(v<score){score=v;pickd=g}});
 if(pickd){S.seats=pickd.map(x=>x.id);draw()}else q('.map').insertAdjacentHTML('beforebegin','<p role="alert">No seats together. Please choose them one by one.</p>')}
function calendarTime(time){
 const [,h,m,suffix]=/^(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(time)||[];
 if(!h)return '';
 const hours=suffix?(+h%12+(suffix.toUpperCase()==='PM'?12:0)):+h;
 return String(hours).padStart(2,'0')+m+'00';
}
function save_(kind,r){const d=r.date.replaceAll('-',''),t=calendarTime(r.time);
 const body=kind=='ics'?['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//CineSeat//EN','BEGIN:VEVENT','UID:'+r.code+'@cineseat','DTSTAMP:'+d+'T000000Z','DTSTART;TZID=Asia/Colombo:'+d+'T'+t,'SUMMARY:'+r.film,'DESCRIPTION:Seats '+r.seats.join(' '),'END:VEVENT','END:VCALENDAR'].join('\r\n'):`CineSeat ticket\n${r.code}\n${r.film}\n${r.date} ${r.time}\nSeats ${r.seats.join(', ')}\nLKR ${r.total}`;
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([body]));a.download=r.code+(kind=='ics'?'.ics':'.txt');a.click()}
