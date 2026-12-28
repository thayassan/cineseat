// Single entry router. Page modules expose render functions; startup code must not
// choose a page independently of the current URL.
const routePath=()=>location.pathname.replace(/\/+$/,'')||'/';
const route=()=>{
 const p=routePath();
 if(p==='/admin'||p==='/admin/login')return window.admin();
 if(p==='/account')return window.account();
 if(p==='/')return window.home();
 return window.home();
};
addEventListener('popstate',route);
route();
