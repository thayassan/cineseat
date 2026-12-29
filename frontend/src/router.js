// Single entry router. Page modules expose render functions; startup code must not
// choose a page independently of the current URL.
const routePath=()=>location.pathname.replace(/\/+$/,'')||'/';
const route=()=>{
 const p=routePath();
 if(p==='/admin'||p==='/admin/login'||p.startsWith('/admin/'))return window.admin();
 if(p==='/account')return window.account();
 if(p==='/movies')return window.movies();
 if(p==='/my-list')return window.myList();
 if(p==='/')return window.home();
 return window.home();
};
addEventListener('popstate',route);
route();
