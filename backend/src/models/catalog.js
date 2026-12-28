const films=[
{id:'doomsday',title:'Avengers: Doomsday',meta:'2026 • English • Superhero • Runtime not listed',runtime:'Not listed',cast:'Robert Downey Jr., Chris Evans, Chris Hemsworth',released:'18 December 2026',about:'Marvel’s heroes come together to face Doctor Doom.',hue:135},
{id:'dune3',title:'Dune: Part Three',meta:'2026 • English • Sci-fi • 2h 30m',runtime:'2h 30m',cast:'Timothée Chalamet, Zendaya, Florence Pugh',released:'18 December 2026',about:'Now Emperor, Paul Atreides must face the cost of his rule.',hue:28},
{id:'jumanji',title:'Jumanji: Open World',meta:'2026 • English • Adventure • 2h 01m',runtime:'2h 01m',cast:'Dwayne Johnson, Kevin Hart, Jack Black, Karen Gillan',released:'25 December 2026',about:'The game breaks loose and brings its chaos into the real world.',hue:175},
{id:'king',title:'King',meta:'2026 • Hindi • Action • 3h 17m',runtime:'3h 17m',cast:'Shah Rukh Khan, Suhana Khan',released:'December 2026',about:'An action thriller led by Shah Rukh Khan.',hue:350}];
const halls={small:['SSS..SSS','SSSSSSSS','SSSSSSSS','PPP..PPP'],large:['SSSSSS..SSSSSS','SSSSSS..SSSSSS','SSSSSS..SSSSSS','SSSSSS..SSSSSS','PPPPPP..PPPPPP','PPPPPP..PPPPPP']};
const shows=[{id:'1830',time:'6:30 PM',hall:'small'},{id:'2115',time:'9:15 PM',hall:'large'}];
const prices={S:{adult:1400,child:1100},P:{adult:1800,child:1500}};
const seats=h=>halls[h].flatMap((r,i)=>{let n=0;return [...r].map((c,col)=>c=='.'?null:{id:'ABCDEF'[i]+(++n),row:i,col,type:c}).filter(Boolean)});
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Colombo'}).format(new Date());
function book(store,b){
 const show=shows.find(s=>s.id===b.show),film=films.find(f=>f.id===b.film);
 const a=b.adult,c=b.child,ids=b.seats;
 if(!show||!film||![a,c].every(n=>Number.isInteger(n)&&n>=0)||!Array.isArray(ids)||!ids.length||ids.length>8||ids.length!==a+c||new Set(ids).size!==ids.length)return{error:'Check your tickets and seats.'};
 if(typeof b.email!='string'||!/^\S+@\S+\.\S+$/.test(b.email))return{error:'Enter a valid email.'};
 const map=seats(show.hall),pick=ids.map(i=>map.find(s=>s.id===i));
 if(pick.includes(undefined))return{error:'Unknown seat.'};
 const date=today(),key=film.id+'-'+show.id+'-'+date,taken=Object.hasOwn(store,key)?store[key]:[];
 if(ids.some(i=>taken.includes(i)))return{error:'A seat was just taken. Choose another.'};
 const total=pick.reduce((t,s,i)=>t+prices[s.type][i<a?'adult':'child'],0);
 store[key]=taken.concat(ids);
 return{code:'CS-'+require('crypto').randomBytes(5).toString('hex').toUpperCase(),film:film.title,time:show.time,date,seats:ids,total};
}
module.exports={today,films,shows,halls,prices,seats,book};
