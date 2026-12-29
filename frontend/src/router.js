// Single entry router. Page modules expose render functions; startup code must not
// choose a page independently of the current URL.
const routePath=()=>location.pathname.replace(/\/+$/,'')||'/';
const route=async()=>{
 const p=routePath();
 if(p==='/admin'||p==='/admin/login'||p.startsWith('/admin/'))return window.admin();
 if(!['/account','/help','/terms','/privacy','/refund-policy'].includes(p)&&!p.startsWith('/ticket/')){
  try{await catalogReady}catch{return staticPage('Catalogue unavailable','<a href="/">Try again</a>')}
  if(routePath()!==p)return;
 }
 if(/^\/movies\/[^/]+$/.test(p))return window.customerMovieDetails();
 if(p==='/checkout')return window.checkoutPage();
 if(/^\/ticket\/[^/]+$/.test(p))return window.ticketPage();
 if(p==='/help')return window.customerHelp();
 if(p==='/terms')return window.customerPolicy('Terms of service');
 if(p==='/privacy')return window.customerPolicy('Privacy policy');
 if(p==='/refund-policy')return window.customerPolicy('Refund policy');
 if(p==='/account')return window.account();
 if(p==='/movies')return window.movies();
 if(p==='/my-list')return window.myList();
 if(p==='/')return window.home();
 return window.home();
};
addEventListener('popstate',route);
route();
