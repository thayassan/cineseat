const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { Readable } = require('node:stream');
const payhere = require('../src/controllers/payhere');
const cinemas = require('../src/controllers/cinemas');
const config = require('../src/config/env');
const { cors } = require('../src/middleware/security');
const digest = (value) => createHash('md5').update(value).digest('hex').toUpperCase();

function fixture() {
  const cfg = {
    organizationId: randomUUID(),
    cinemaSlug: 'ocean',
    origins: ['https://cinema.example'],
    payhereEnabled: true,
    payhereSandbox: true,
    payhereMerchantId: '123456',
    payhereMerchantSecret: randomUUID(),
    payhereReturnUrl: 'https://cinema.example/payment/return',
    payhereCancelUrl: 'https://cinema.example/payment/cancel',
    payhereNotifyUrl: 'https://cinema.example/api/payhere/notify',
    planPrice: 4500,
  };
  const order = randomUUID(),
    user = { id: randomUUID(), email_confirmed_at: 'verified', email: 'user@example.invalid' };
  const client = {
    auth: { getUser: async () => ({ data: { user } }) },
    rpc: async () => ({ data: { role: 'owner', step: 'ready' } }),
  };
  const calls = [];
  const supabase = {
    client: () => client,
    admin: {
      rpc: async (name, params) => {
        calls.push({ name, params });
        return { data: { order, amount: params.kind === 'subscription' ? 4500 : 1400 } };
      },
    },
  };
  function request(body, notification = false) {
    const req = Readable.from([notification ? body : JSON.stringify(body)]);
    req.method = 'POST';
    req.url = notification ? '/api/payhere/notify' : '/api/payhere/checkout';
    req.headers = notification
      ? { 'content-type': 'application/x-www-form-urlencoded' }
      : { cookie: 'sid=customer', origin: cfg.origins[0], 'content-type': 'application/json' };
    const res = {
      setHeader() {},
      writeHead() {},
      end(json) {
        res.data = JSON.parse(json).data;
      },
    };
    cors(cfg, req, res);
    return { req, res, supabase, cfg };
  }
  return { cfg, user, client, order, request, calls };
}
const contact = {
  first_name: 'Test',
  last_name: 'Customer',
  phone: '0771234567',
  address: 'Test Street',
  city: 'Colombo',
};

test('checkout ignores browser prices and emails, binds order to a verified user and tenant', async () => {
  const { request, order, calls, user, cfg, client } = fixture();
  const hold = randomUUID();
  const checkout = request({
    ...contact,
    kind: 'tickets',
    hold,
    expected: 1400,
    amount: 1,
    email: 'wrong@example.invalid',
    order_id: 'other',
  });
  await payhere.checkout(checkout);
  const { action, fields } = checkout.res.data;
  assert.equal(action, 'https://sandbox.payhere.lk/pay/checkout');
  assert.equal(fields.amount, '1400.00');
  assert.equal(fields.order_id, order);
  assert.equal(fields.email, user.email);
  assert.equal(
    fields.hash,
    digest('123456' + order + '1400.00LKR' + digest(cfg.payhereMerchantSecret)),
  );
  assert.equal(new URL(fields.return_url).searchParams.get('cinema'), 'ocean');
  assert.equal(JSON.stringify(fields).includes(cfg.payhereMerchantSecret), false);
  assert.equal(calls[0].params.p_org, cfg.organizationId);
  assert.equal(calls[0].params.p_user, user.id);
  assert.equal(calls[0].params.hold_id, hold);
  await assert.rejects(
    payhere.checkout(request({ ...contact, kind: 'tickets', hold, expected: 5 })),
    { status: 409 },
  );
  const plan = request({ ...contact, kind: 'subscription', expected: 4500 });
  await payhere.checkout(plan);
  assert.equal(plan.res.data.fields.amount, '4500.00');
  client.rpc = async () => ({ data: { role: 'manager', step: 'ready' } });
  await assert.rejects(payhere.checkout(request({ ...contact, kind: 'subscription' })), {
    status: 403,
  });
  user.email_confirmed_at = null;
  await assert.rejects(payhere.checkout(request({ ...contact, kind: 'tickets', hold })), {
    status: 403,
  });
  cfg.payhereEnabled = false;
  await assert.rejects(payhere.checkout(request({})), { status: 503 });
});
test('only verified form notifications reach settlement, browser writes still require origin', async () => {
  const { request, order, cfg, calls } = fixture();
  const notice = {
    merchant_id: '123456',
    order_id: order,
    payhere_currency: 'LKR',
    payhere_amount: '1400.00',
    status_code: '2',
    payment_id: '654321',
    md5sig: digest('123456' + order + '1400.00LKR2' + digest(cfg.payhereMerchantSecret)),
  };
  for (const mutation of [
    { payhere_amount: '1.00' },
    { order_id: randomUUID() },
    { merchant_id: '0000' },
    { payhere_currency: 'USD' },
    { md5sig: 'x' },
    { status_code: '-3' },
  ]) {
    await assert.rejects(
      payhere.notify(request(new URLSearchParams({ ...notice, ...mutation }).toString(), true)),
      { status: 400 },
    );
  }
  const body = new URLSearchParams(notice).toString();
  await assert.rejects(payhere.notify(request(body + '&status_code=2', true)), { status: 400 });
  assert.equal(calls.length, 0);
  await payhere.notify(request(body, true));
  assert.deepEqual(calls, [
    {
      name: 'settle_order',
      params: {
        order_key: order,
        gateway: 'sandbox',
        merchant_id: '123456',
        received: '1400.00',
        code: 2,
        reference: '654321',
      },
    },
  ]);
  for (const url of ['/api/payhere/checkout', '/api/admin/staff', '/api/payhere/notify/']) {
    assert.throws(() => cors(cfg, { method: 'POST', headers: {}, url }, { setHeader() {} }), {
      status: 403,
    });
  }
});
test('trial registration requires a verified account and works without paid renewals', async () => {
  const { request, user, cfg, client, calls } = fixture();
  const trial = config({ CINEMA_SIGNUP: '1' });
  Object.assign(cfg, { cinemaSignup: trial.cinemaSignup, planPrice: trial.planPrice, payhereEnabled: trial.payhereEnabled });
  const ctx = request({ name: 'Ocean', slug: 'ocean' });
  client.rpc = async () => ({ data: [] });
  await cinemas.directory(ctx);
  assert.deepEqual(ctx.res.data, { cinemas: [], signup: true, monthly: null });
  await assert.rejects(payhere.checkout(request({ kind: 'subscription', expected: 0 })), { status: 503 });
  user.email_confirmed_at = null;
  await assert.rejects(cinemas.create(ctx), { status: 403 });
  assert.equal(calls.length, 0);
  user.email_confirmed_at = 'verified';
  await cinemas.create(ctx);
  assert.deepEqual(calls, [
    { name: 'open_cinema', params: { founder_id: user.id, label: 'Ocean', handle: 'ocean' } },
  ]);
  cfg.cinemaSignup = false;
  await assert.rejects(cinemas.create(request({})), { status: 503 });
});
test('unknown cinema links never fall back or mutate another request', async () => {
  const { cfg } = fixture();
  const original = cfg.organizationId;
  const make = (slug) => ({
    cfg,
    url: new URL('https://test.example/api/admin/shows?cinema=' + slug + '&id=2'),
    supabase: {
      db: {
        rpc: async (name, { p_slug }) => ({
          data: p_slug === 'invalid' ? null : { id: p_slug, slug: p_slug, mode: 'demo' },
        }),
      },
    },
  });
  const a = make('first'),
    b = make('second');
  await Promise.all([cinemas.select(a), cinemas.select(b)]);
  assert.equal(a.cfg.organizationId, 'first');
  assert.equal(b.cfg.organizationId, 'second');
  assert.equal(a.url.search, '?id=2');
  assert.equal(cfg.organizationId, original);
  await assert.rejects(cinemas.select(make('invalid')), { status: 404 });
  assert.equal(config({}).payhereEnabled, false);
  assert.throws(() => config({ PAYHERE_ENABLED: '1' }), /credentials/);
  assert.throws(
    () =>
      config({
        PAYHERE_ENABLED: '1',
        PAYHERE_SANDBOX: '0',
        PAYHERE_MERCHANT_ID: '12345',
        PAYHERE_MERCHANT_SECRET: 'test',
      }),
    /production/,
  );
});
