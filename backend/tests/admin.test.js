const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Readable } = require('node:stream');
const admin = require('../src/controllers/admin');
const account = require('../src/controllers/account');

function staffRequest(path, body, role = 'counter') {
  const id = randomUUID(),
    org = randomUUID();
  const client = {
    auth: { getUser: async () => ({ data: { user: { id } } }) },
    from() {
      return this;
    },
    select() {
      return this;
    },
    eq() {
      return this;
    },
    is() {
      return this;
    },
    maybeSingle: async () => ({ data: { role } }),
    rpc(name, args) {
      if (name === 'staff_assurance') return { data: { role, step: 'ready', fresh: true } };
      this.args = args;
      return { data: {} };
    },
  };
  const req = Readable.from([JSON.stringify(body || {})]);
  req.method = body ? 'POST' : 'GET';
  req.headers = { cookie: 'sid=' + randomUUID(), 'content-type': 'application/json' };
  return {
    req,
    res: { writeHead() {}, end() {} },
    url: new URL(path, 'http://localhost'),
    cfg: { organizationId: org },
    supabase: { client: () => client },
  };
}
test('staff requests reject client-supplied totals, staff IDs, tenant changes and unsupported methods', async () => {
  for (const [resource, body, role] of [
    ['sales', { total: 1 }],
    ['sales', { sold_by: randomUUID() }],
    ['films', { organization_id: randomUUID() }, 'manager'],
    ['staff', { user_id: randomUUID() }, 'owner'],
  ]) {
    const ctx = staffRequest('/api/admin/' + resource, body, role);
    await assert.rejects(admin(ctx), { status: 400 });
    assert.equal(ctx.supabase.client().args, undefined);
  }
  const ctx = staffRequest('/api/admin/bookings?q=test%2Bfilter%40example.org%25%2C%28');
  await admin(ctx);
  assert.equal(ctx.supabase.client().args.args.q, 'test+filter@example.org');
  for (const method of ['PATCH', 'DELETE']) {
    ctx.req.method = method;
    await assert.rejects(admin(ctx), { status: 405 });
  }
});
test('granting access to an existing account does not create a duplicate', async () => {
  const ctx = staffRequest(
    '/api/admin/staff',
    { action: 'invite', email: 'staff@example.invalid', role: 'manager' },
    'owner',
  );
  ctx.limit = () => {};
  ctx.cfg.supabaseServiceRoleKey = randomUUID();
  ctx.supabase.admin = {
    auth: {
      admin: {
        listUsers: async () => ({
          data: { users: [{ email: 'staff@example.invalid', id: randomUUID() }] },
        }),
      },
    },
  };
  await admin(ctx);
  assert.equal(ctx.supabase.client().args.op, 'membership');
});
test('logout requests local session revocation before expiring both cookies', async () => {
  const ctx = staffRequest('/api/account/logout', {});
  let revoked = false,
    cleared = false;
  ctx.supabase.admin = {
    auth: {
      admin: {
        signOut: async (token, scope) => {
          revoked = Boolean(token) && scope === 'local';
          return { error: null };
        },
      },
    },
  };
  ctx.res.setHeader = (name, values) => {
    cleared =
      revoked &&
      name === 'Set-Cookie' &&
      values.length === 2 &&
      values.every((v) => v.includes('Max-Age=0'));
  };
  await account(ctx, 'logout');
  assert.ok(cleared);
});
test('movie lookup requires management access and a valid query', async () => {
  for (const role of ['counter', 'customer'])
    await assert.rejects(admin(staffRequest('/api/admin/tmdb?q=film', null, role)), {
      status: 403,
    });
  await assert.rejects(admin(staffRequest('/api/admin/tmdb?id=invalid', null, 'manager')), {
    status: 400,
  });
});
test('TMDB feeds reject unknown and mixed query parameters', async () => {
  for (const query of ['feed=other', 'feed=popular&q=du', 'feed=trending&id=20']) {
    await assert.rejects(admin(staffRequest('/api/admin/tmdb?' + query, null, 'manager')), {
      status: 400,
    });
  }
});

test('global sign out is explicit and profile preferences are scoped to the signed-in user', async () => {
  const ctx = staffRequest('/api/account/logout', { everywhere: true });
  let scope;
  ctx.supabase.admin = {
    auth: {
      admin: {
        async signOut(token, value) {
          scope = value;
          return { error: null };
        },
      },
    },
  };
  ctx.res.setHeader = () => {};
  await account(ctx, 'logout');
  assert.equal(scope, 'global');
  const update = staffRequest('/api/account/update', {
    id: 'other',
    preferences: {
      movies: ['Tamil', 'Other'],
      seat: 'Premium',
      avatar: 'invalid',
      language: 'Sinhala',
      promotions: false,
    },
  });
  let saved;
  update.supabase.client().upsert = async (value) => {
    saved = value;
    return { error: null };
  };
  await account(update, 'update');
  assert.notEqual(saved.id, 'other');
  assert.deepEqual(saved.preferences, {
    language: 'Sinhala',
    movies: ['Tamil'],
    seat: 'Premium',
    avatar: '',
    promotions: false,
    reminders: false,
  });
});
