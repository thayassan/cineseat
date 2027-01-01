const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const platform = require('../src/controllers/platform');
const reminders = require('../src/services/plan-mail');

test('platform routes use the verified caller, reject scoped links and enforce reauthentication', async () => {
  const ctx = (token, body, result) => {
    const req = Readable.from([JSON.stringify(body || {})]);
    req.method = body ? 'POST' : 'GET';
    req.headers = { 'content-type': 'application/json', cookie: token ? 'sid=' + token : '' };
    const res = {
      writeHead() {},
      end(s) {
        this.data = JSON.parse(s).data;
      },
    };
    return {
      req,
      res,
      limit() {},
      cfg: { payhereEnabled: false },
      url: new URL('https://test.invalid/api/super-admin'),
      supabase: {
        client: (actual) => ({
          auth: {
            getUser: async () => ({
              data: { user: { email: 'owner@example.invalid', email_confirmed_at: 'today' } },
            }),
          },
          rpc: async (fn, params) => {
            assert.equal(actual, token);
            assert.equal(fn, 'platform_console');
            assert.equal(params.op, body?.action || 'read');
            return result;
          },
        }),
      },
    };
  };
  const body = { action: 'pause', reason: 'A valid reason', revision: 0 };
  await assert.rejects(platform(ctx(null)), { status: 401 });
  await assert.rejects(platform(ctx('u', null, { error: { code: '42501' } })), { status: 403 });
  const scoped = ctx('u', body);
  scoped.url.search = '?cinema=other';
  await assert.rejects(platform(scoped), { status: 400 });
  await assert.rejects(platform(ctx('u', { ...body, action: 'enable_payments' })), { status: 400 });
  await assert.rejects(platform(ctx('u', body, { data: { step: 'reauth' } })), {
    status: 403,
    data: { step: 'reauth' },
  });
  const read = ctx('u', null, { data: { cinemas: [] } });
  await platform(read);
  assert.equal(read.res.data.renewals, false);
});
test('owner mail stays queued without sender credentials, uses a stable delivery key and acknowledges success only', async () => {
  const env = {
    PLAN_FROM: 'Sender <team@example.invalid>',
    RESEND_API_KEY: 'fake',
    SUPABASE_SERVICE_ROLE_KEY: 'fake',
  };
  const m = {
    id: 'notice-id',
    kind: 'week',
    to: 'owner@example.invalid',
    name: 'Test',
    deadline: '2027-02-01T00:00:00Z',
    slug: 'cinema-one',
  };
  let calls = [],
    available = true;
  const db = {
    rpc: async (name, args) => {
      assert.equal(name, 'plan_delivery');
      calls.push(args.done);
      const data = available ? m : null;
      available = false;
      return { data };
    },
  };
  const site = 'https://example.invalid';
  await reminders.deliver(db, site, {});
  assert.deepEqual(calls, []);
  const send = async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(options.headers['Idempotency-Key'], 'plan/notice-id');
    const payload = JSON.parse(options.body);
    assert.deepEqual(payload.to, [m.to]);
    assert.ok(
      payload.text.includes('https://example.invalid/admin/subscription?cinema=cinema-one'),
    );
    assert.ok(payload.text.includes('Colombo'));
    return { ok: true };
  };
  await assert.rejects(
    reminders.deliver(db, site, env, async () => {
      throw Error('offline');
    }),
  );
  assert.deepEqual(calls, [null]);
  available = true;
  await reminders.deliver(db, site, env, send);
  assert.deepEqual(calls, [null, null, m.id, null]);
});
