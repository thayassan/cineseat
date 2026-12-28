const send=(res,status,body)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(body))};
class HttpError extends Error{constructor(status,message,data){super(message);this.status=status;this.data=data}}
module.exports={HttpError,ok:(res,data)=>send(res,200,{success:true,data,error:null}),fail:(res,s,error,data=null)=>send(res,s,{success:false,data,error})};
