// Your own pictures: public/posters/<film id>.jpg
C.films.forEach(f=>{const i=new Image();i.onload=()=>{f.poster=f.image=new URL('posters/'+f.id+'.jpg',location.href).href;if(['home','movies','film'].includes(view.v)){restoring=true;window[view.v](view.a);restoring=false}};i.src='posters/'+f.id+'.jpg'});

