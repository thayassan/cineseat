const crypto=require('crypto'),{ok,fail}=require('../utils/respond'),{tokenOf}=require('../middleware/auth'),{readJson}=require('../middleware/security');
const md5=s=>crypto.createHash('md5').update(s).digest('hex').toUpperCase();
exports.checkout=async({req,res,cfg,supabase})=>{
 return fail(res,503,'PayHere checkout is disabled until server-side booking pricing is implemented.');
 /* Phase 9: accept only a booking ID, calculate the amount from the database,
    verify ownership, and generate the PayHere hash server-side. */
 /* istanbul ignore next */
 const token=tokenOf(req);if(!token)return fail(res,401,'Please sign in.');
 if(!cfg.payhereMerchantId||!cfg.payhereMerchantSecret)return fail(res,503,'PayHere Sandbox is not configured. Add PAYHERE_MERCHANT_ID and PAYHERE_MERCHANT_SECRET.');
 const b=await readJson(req),amount=Number(b.amount),orderId=String(b.order_id||'').trim();
 if(!orderId||!Number.isFinite(amount)||amount<=0||!/^\S+@\S+\.\S+$/.test(String(b.email||'')))return fail(res,400,'Valid order, amount, and email are required.');
 const currency='LKR',formatted=amount.toFixed(2),hash=md5(cfg.payhereMerchantId+orderId+formatted+currency+md5(cfg.payhereMerchantSecret));
 return ok(res,{action:cfg.payhereSandbox?'https://sandbox.payhere.lk/pay/checkout':'https://www.payhere.lk/pay/checkout',fields:{merchant_id:cfg.payhereMerchantId,return_url:cfg.payhereReturnUrl,cancel_url:cfg.payhereCancelUrl,notify_url:cfg.payhereNotifyUrl,first_name:String(b.first_name||'CineSeat'),last_name:String(b.last_name||'Customer'),email:b.email,phone:String(b.phone||'0000000000'),address:'CineSeat',city:'Colombo',country:'Sri Lanka',order_id:orderId,items:String(b.items||'CineSeat booking'),currency,amount:formatted,hash}});
};
