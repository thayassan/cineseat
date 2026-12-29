const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, randomInt, createHash } = require('node:crypto');
const { signIn } = require('../src/services/sign-in');
const { requireStaff } = require('../src/services/staff-access');
const service = require('../src/services/supabase');

const email = 'employee@example.invalid';
const code = () => String(randomInt(100000, 1000000));
const session = () => ({ access_token: randomUUID(), refresh_token: randomUUID() });
function context() {
  const auth = {};
  const res = {
    setHeader(name, v) {
      if (name === 'Set-Cookie') this.cookies = v;
    },
    writeHead(status) {
      this.status = status;
    },
    end(text) {
      this.data = JSON.parse(text).data;
    },
  };
  const ctx = {
    req: { headers: { origin: 'http://localhost:5173' } },
    res,
    auth,
    cfg: {
      organizationId: randomUUID(),
      sameSite: 'Lax',
      prod: true,
      origins: ['http://localhost:5173'],
    },
    supabase: {
      authClient: () => auth,
      client: () => ({
        rpc: async (fn, body) => {
          assert.equal(fn, 'staff_assurance');
          assert.equal(body.p_org, ctx.cfg.organizationId);
          return { data: ctx.access };
        },
      }),
    },
  };
  return ctx;
}
function hasSession(res) {
  assert.ok(
    ['sid', 'srefresh'].every((name) =>
      res.cookies.some(
        (cookie) =>
          cookie.startsWith(name + '=') &&
          cookie.includes('HttpOnly') &&
          cookie.includes('Secure') &&
          cookie.includes('SameSite=Lax'),
      ),
    ),
  );
  assert.ok(!JSON.stringify(res.data).includes('token'));
}
test('customer code, incorrect or expired response, successful sign-in and cookie rotation', async () => {
  const ctx = context();
  let sends = 0;
  ctx.auth.signInWithOtp = async ({ options }) => {
    assert.ok(options.shouldCreateUser);
    sends++;
    return {};
  };
  await signIn(ctx, 'code', { email });
  assert.equal(sends, 1);
  await assert.rejects(signIn(ctx, 'code', { email, staff: true }), { status: 400 });
  for (const reason of ['invalid', 'expired']) {
    ctx.auth.verifyOtp = async () => ({ error: new Error(reason) });
    await assert.rejects(signIn(ctx, 'verify', { email, code: code() }), { status: 400 });
    assert.ok(!ctx.res.cookies);
  }
  ctx.auth.verifyOtp = async ({ type }) => {
    assert.equal(type, 'email');
    return { data: { session: session() } };
  };
  await signIn(ctx, 'verify', { email, code: code() });
  hasSession(ctx.res);
  const old = ctx.res.cookies;
  ctx.req.headers.cookie = old.map((x) => x.split(';')[0]).join('; ');
  ctx.auth.refreshSession = async ({ refresh_token }) => {
    assert.ok(old[1].includes(refresh_token));
    return { data: { session: session() } };
  };
  await signIn(ctx, 'refresh', {});
  hasSession(ctx.res);
  assert.ok(old.every((value, i) => value !== ctx.res.cookies[i]));
  ctx.auth.refreshSession = async () => ({ error: {} });
  await assert.rejects(signIn(ctx, 'refresh', {}), { status: 401 });
});
test('password login accepts active staff only and enrollment does not grant staff privileges', async () => {
  const ctx = context();
  let revoked = false;
  ctx.auth.signOut = async () => {
    revoked = true;
  };
  ctx.auth.signInWithPassword = async () => ({ data: { session: session() } });
  const details = { email, password: randomUUID() };
  await assert.rejects(signIn(ctx, 'password', details), { status: 403 });
  assert.ok(revoked && !ctx.res.cookies);
  ctx.access = { role: 'manager', step: 'mfa' };
  await signIn(ctx, 'password', details);
  hasSession(ctx.res);
  assert.throws(() => requireStaff(ctx.access, ['manager'], 'films'), { status: 403 });
  assert.throws(
    () => requireStaff({ role: 'owner', step: 'ready', fresh: false }, ['owner'], 'membership'),
    { status: 403 },
  );
  ctx.access = { role: 'counter', step: 'ready' };
  await signIn(ctx, 'password', details);
  hasSession(ctx.res);
});
test('authenticator enrollment, challenge, factor ownership and refreshed cookies', async () => {
  const ctx = context();
  ctx.req.headers.cookie = 'sid=' + randomUUID() + '; srefresh=' + randomUUID();
  const factor = { id: randomUUID(), status: 'unverified', factor_type: 'totp' };
  const user = { factors: [] };
  ctx.auth.setSession = async (current) => ({ data: { session: current, user } });
  ctx.auth.mfa = {
    enroll: async () => ({
      data: {
        id: factor.id,
        totp: { qr_code: 'data:image/svg+xml;utf-8,<svg/>', secret: randomUUID() },
      },
    }),
    challengeAndVerify: async () => ({ error: {} }),
  };
  ctx.access = { role: 'counter', step: 'ready' };
  await assert.rejects(signIn(ctx, 'mfa', {}), { status: 403 });
  ctx.access = { role: 'owner', step: 'mfa' };
  await signIn(ctx, 'mfa', {});
  assert.ok(ctx.res.data.qr && !ctx.res.data.secret);
  user.factors = [factor];
  const verify = () => signIn(ctx, 'mfa-verify', { factor: factor.id, code: code() });
  await assert.rejects(verify(), { status: 400 });
  ctx.auth.mfa.challengeAndVerify = async () => ({ data: session() });
  await verify();
  hasSession(ctx.res);
  user.factors.push({ ...factor, id: randomUUID(), status: 'verified' });
  await signIn(ctx, 'mfa', {});
  assert.ok(!ctx.res.data.qr);
  await assert.rejects(verify(), { status: 400 });
  ctx.access = { role: 'owner', step: 'expired' };
  await assert.rejects(signIn(ctx, 'mfa', {}), { status: 403 });
});
test('recovery preserves membership privacy and rechecks invitation and existing MFA before password change', async () => {
  const ctx = context();
  let member = false,
    sent = 0,
    updates = 0;
  ctx.cfg.supabaseServiceRoleKey = randomUUID();
  ctx.supabase.admin = {
    auth: {
      admin: { listUsers: async () => ({ data: { users: [{ id: randomUUID(), email }] } }) },
    },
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
    async maybeSingle() {
      return { data: member ? {} : null };
    },
  };
  ctx.auth.resetPasswordForEmail = async () => {
    sent++;
    return {};
  };
  await signIn(ctx, 'recovery', { email });
  const anonymous = ctx.res.data;
  assert.equal(sent, 0);
  member = true;
  await signIn(ctx, 'recovery', { email });
  assert.deepEqual(anonymous, ctx.res.data);
  assert.equal(sent, 1);
  const details = { email, code: code(), password: randomUUID() };
  ctx.auth.verifyOtp = async ({ type }) => {
    assert.equal(type, 'recovery');
    return { data: { session: session() } };
  };
  ctx.auth.signOut = async () => ({});
  ctx.auth.updateUser = async () => {
    updates++;
    return {};
  };
  ctx.auth.getUser = async () => ({
    data: { user: { factors: [{ id: randomUUID(), factor_type: 'totp', status: 'verified' }] } },
  });
  await assert.rejects(signIn(ctx, 'reset', details), { status: 403 });
  ctx.access = { role: 'owner', step: 'signin' };
  await assert.rejects(signIn(ctx, 'reset', details), { status: 400 });
  assert.equal(updates, 0);
  ctx.auth.mfa = { challengeAndVerify: async () => ({ data: session() }) };
  await signIn(ctx, 'reset', { ...details, authenticator: code() });
  assert.equal(updates, 1);
  assert.ok(!ctx.res.cookies);
});
test('Google uses S256 and a browser-bound verifier, a fixed callback and owner-only staff entry', async (t) => {
  const ctx = context();
  ctx.cfg.supabaseUrl = 'https://auth.example.invalid';
  ctx.cfg.supabaseAnonKey = randomUUID();
  let exchange = 0,
    logout = 0,
    challenge;
  const originalFetch = global.fetch;
  t.after(() => {
    global.fetch = originalFetch;
  });
  global.fetch = async (input, opts) => {
    const target = new URL(input);
    assert.equal(target.origin, ctx.cfg.supabaseUrl);
    if (target.pathname.endsWith('/settings')) return Response.json({ external: { google: true } });
    if (target.pathname.endsWith('/logout')) {
      logout++;
      return new Response(null, { status: 204 });
    }
    if (target.pathname.endsWith('/token')) {
      exchange++;
      const { code_verifier } = JSON.parse(opts.body);
      assert.ok(createHash('sha256').update(code_verifier).digest('base64url') === challenge);
      return Response.json({
        ...session(),
        expires_in: 3600,
        token_type: 'bearer',
        user: { id: randomUUID() },
      });
    }
    throw new Error('Unexpected Auth request.');
  };
  ctx.supabase = service(ctx.cfg);
  ctx.supabase.client = () => ({ rpc: async () => ({ data: ctx.access }) });
  const start = async (staff) => {
    await signIn(ctx, 'google', { staff, redirectTo: 'https://elsewhere.invalid' });
    const url = new URL(ctx.res.data.url);
    assert.equal(url.searchParams.get('redirect_to'), ctx.req.headers.origin + '/auth/callback');
    assert.equal(url.searchParams.get('prompt'), 'select_account');
    assert.equal(url.searchParams.get('code_challenge_method').toLowerCase(), 's256');
    challenge = url.searchParams.get('code_challenge');
    assert.ok(ctx.res.cookies[0].includes('HttpOnly') && !url.searchParams.has('code_verifier'));
    ctx.req.headers.cookie = ctx.res.cookies[0].split(';')[0];
  };
  const finish = () => signIn(ctx, 'google-return', { code: randomUUID(), staff: false });
  await assert.rejects(finish(), { status: 400 });
  assert.equal(exchange, 0);
  await start(false);
  await finish();
  hasSession(ctx.res);
  assert.equal(ctx.res.data.staff, false);
  await start(true);
  ctx.access = { role: 'manager', step: 'ready' };
  await assert.rejects(finish(), { status: 403 });
  assert.equal(logout, 1);
  await start(true);
  ctx.access = { role: 'owner', step: 'mfa' };
  await finish();
  hasSession(ctx.res);
  assert.equal(ctx.res.data.staff, true);
});
