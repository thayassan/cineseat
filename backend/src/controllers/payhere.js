const { createHash, timingSafeEqual } = require('node:crypto');
const { ok, HttpError } = require('../utils/respond');
const { readJson } = require('../middleware/security');
const { staffAccess, requireStaff } = require('../services/staff-access');
const { user } = require('./cinemas');
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
// PayHere Checkout API canonical format. Sign only the persisted server quote.
const digest = (value) => createHash('md5').update(value).digest('hex').toUpperCase();
const environment = (cfg) => (cfg.payhereSandbox ? 'sandbox' : 'live');
const signature = (cfg, order, amount, status = '') =>
  digest(
    cfg.payhereMerchantId + order + amount + 'LKR' + status + digest(cfg.payhereMerchantSecret),
  );
function enabled({ cfg, supabase }) {
  if (!cfg.payhereEnabled || !supabase.admin)
    throw new HttpError(503, 'PayHere is not configured.');
}
function returnAddress(base, order, slug) {
  const url = new URL(base);
  url.searchParams.set('order', order);
  url.searchParams.set('cinema', slug);
  return url.href;
}
function contact(body) {
  const fields = {};
  for (const key of ['first_name', 'last_name', 'phone', 'address', 'city']) {
    const value = body[key];
    if (
      typeof value !== 'string' ||
      !value.trim() ||
      value.length > 100 ||
      /[<>\x00-\x1f]/.test(value)
    )
      throw new HttpError(400, 'Enter your billing name, phone, address and city.');
    fields[key] = value.trim();
  }
  fields.phone = fields.phone.replace(/[() -]/g, '');
  if (!/^\+?\d{9,15}$/.test(fields.phone)) throw new HttpError(400, 'Check your phone number.');
  return fields;
}
exports.checkout = async (ctx) => {
  enabled(ctx);
  const { req, res, cfg, supabase } = ctx;
  const { client, user: payer } = await user(ctx);
  const body = await readJson(req);
  const subscription = body.kind === 'subscription';
  if (!cfg.cinemaSlug || (!subscription && (body.kind !== 'tickets' || !uuid.test(body.hold))))
    throw new HttpError(400, 'Choose a valid cinema and reservation.');
  if (subscription) {
    requireStaff(await staffAccess(client, cfg.organizationId), ['owner']);
    if (body.expected !== cfg.planPrice)
      throw new HttpError(409, 'Plan price changed. Refresh before paying.');
    if (!cfg.planPrice) throw new HttpError(409, 'Plan pricing has not been configured.');
  }
  const fields = contact(body);
  const { data, error } = await supabase.admin.rpc('start_order', {
    p_org: cfg.organizationId,
    p_user: payer.id,
    kind: body.kind,
    hold_id: subscription ? null : body.hold,
    gateway: environment(cfg),
    merchant_id: cfg.payhereMerchantId,
    monthly_price: cfg.planPrice,
  });
  if (error)
    throw new HttpError(
      409,
      error.code === 'P0001'
        ? error.message
        : 'Could not start payment. Check your order and try again.',
    );
  // Detect stale UI totals without trusting them for the charge.
  if (body.expected !== data.amount)
    throw new HttpError(409, 'The price changed. Refresh before paying.');
  const amount = data.amount.toFixed(2),
    order = data.order;
  return ok(res, {
    action: cfg.payhereSandbox
      ? 'https://sandbox.payhere.lk/pay/checkout'
      : 'https://www.payhere.lk/pay/checkout',
    fields: {
      ...fields,
      email: payer.email,
      country: 'Sri Lanka',
      merchant_id: cfg.payhereMerchantId,
      return_url: returnAddress(cfg.payhereReturnUrl, order, cfg.cinemaSlug),
      cancel_url: returnAddress(cfg.payhereCancelUrl, order, cfg.cinemaSlug),
      notify_url: cfg.payhereNotifyUrl,
      order_id: order,
      items: subscription ? 'CineSeat cinema subscription - one month' : 'Cinema tickets',
      currency: 'LKR',
      amount,
      hash: signature(cfg, order, amount),
    },
  });
};
exports.notify = async (ctx) => {
  enabled(ctx);
  const { req, res, cfg, supabase } = ctx;
  if (!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type'] || ''))
    throw new HttpError(415, 'Expected payment form.');
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 16384) throw new HttpError(413, 'Request too large.');
  }
  const params = new URLSearchParams(raw);
  const read = (key) => (params.getAll(key).length === 1 ? params.get(key) : '');
  const order = read('order_id'),
    amount = read('payhere_amount'),
    status = read('status_code'),
    sig = read('md5sig'),
    ref = read('payment_id');
  if (
    !uuid.test(order) ||
    read('merchant_id') !== cfg.payhereMerchantId ||
    read('payhere_currency') !== 'LKR' ||
    !/^\d{1,10}\.\d{2}$/.test(amount) ||
    !['0', '2', '-1', '-2', '-3'].includes(status) ||
    (status === '2' && !/^[A-Za-z0-9_-]{1,100}$/.test(ref)) ||
    !/^[a-f0-9]{32}$/i.test(sig) ||
    !timingSafeEqual(
      Buffer.from(sig.toUpperCase()),
      Buffer.from(signature(cfg, order, amount, status)),
    )
  )
    throw new HttpError(400, 'Invalid payment notification.');
  const { error } = await supabase.admin.rpc('settle_order', {
    order_key: order,
    gateway: environment(cfg),
    merchant_id: cfg.payhereMerchantId,
    received: amount,
    code: Number(status),
    reference: ref,
  });
  if (error)
    throw new HttpError(error.code === 'P0001' ? 400 : 503, 'Payment could not be reconciled.');
  return ok(res, { received: true });
};
exports.status = async (ctx) => {
  const { url, cfg, res } = ctx;
  const key = url.searchParams.get('order');
  if (!uuid.test(key)) throw new HttpError(400, 'Invalid order reference.');
  const { client } = await user(ctx);
  const { data, error } = await client.rpc('order_status', {
    p_org: cfg.organizationId,
    order_key: key,
  });
  if (error || !data) throw new HttpError(404, 'Order unavailable for this account.');
  return ok(res, data);
};
