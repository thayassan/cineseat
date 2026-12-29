const { findUser } = require('./directory');
const { staffAccess } = require('./staff-access');
const { ok, HttpError } = require('../utils/respond');
const { tokenOf } = require('../middleware/auth');

const cookie = (cfg, name, value, age) =>
  `${name}=${value}; HttpOnly; Path=/; Max-Age=${age}; SameSite=${cfg.sameSite}${cfg.prod ? '; Secure' : ''}`;
const refreshOf = (req) => req.headers.cookie?.match(/(?:^|;\s*)srefresh=([^;]+)/)?.[1];
function sessionCookies({ cfg, res }, session, extra = []) {
  res.setHeader('Set-Cookie', [
    cookie(cfg, 'sid', session?.access_token || '', session ? 604800 : 0),
    cookie(cfg, 'srefresh', session?.refresh_token || '', session ? 2592000 : 0),
    ...extra,
  ]);
}
const expired = () => new HttpError(401, 'Please sign in again.', { signedOut: true });
const denied = () => new HttpError(403, 'Check your sign-in details and staff invitation.');
function validateCode(value) {
  if (typeof value !== 'string' || !/^\d{6}$/.test(value))
    throw new HttpError(400, 'Enter the six-digit code.');
  return value;
}
function emailOf(body) {
  const email = String(body.email || '')
    .trim()
    .toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new HttpError(400, 'Enter a valid email address.');
  return email;
}
async function acceptStaff(ctx, auth, session, ownerOnly = false) {
  try {
    const access = await staffAccess(
      ctx.supabase.client(session.access_token),
      ctx.cfg.organizationId,
    );
    if (
      !access ||
      (ownerOnly && access.role !== 'owner') ||
      !['ready', 'mfa'].includes(access.step)
    )
      throw denied();
  } catch (error) {
    await auth.signOut({ scope: 'local' });
    throw error;
  }
}

// Only the SDK's temporary PKCE verifier survives the redirect. No provider or
// Supabase session is serialized to the browser's JS storage.
async function google(ctx, action, body) {
  const { req, res, cfg, supabase } = ctx;
  const starting = action === 'google';
  const pending = req.headers.cookie?.match(
    /(?:^|;\s*)cs_google=(customer|owner)\.([\w-]{40,512})(?:;|$)/,
  );
  const clear = cookie(cfg, 'cs_google', '', 0);
  const owner = starting ? body.staff === true : pending?.[1] === 'owner';
  const failed = () =>
    new HttpError(400, 'Google sign-in did not finish. Please try again.', { staff: owner });
  const storage = new Map();
  const key = 'cineseat-code-verifier';
  if (!starting) {
    res.setHeader('Set-Cookie', [clear]);
    if (!pending || typeof body.code !== 'string' || !/^[\w-]{8,512}$/.test(body.code))
      throw failed();
    storage.set(key, Buffer.from(pending[2], 'base64url').toString());
  }
  const auth = supabase.authClient({
    flowType: 'pkce',
    persistSession: true,
    storageKey: 'cineseat',
    storage: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v),
      removeItem: (k) => storage.delete(k),
    },
  });
  if (starting) {
    const origin = req.headers.origin;
    if (!cfg.origins.includes(origin)) throw new HttpError(403, 'Origin not allowed.');
    if (!(await supabase.googleEnabled()))
      throw new HttpError(
        503,
        owner
          ? 'Google sign-in is unavailable. Use your staff password.'
          : 'Google sign-in is unavailable. Use an email code.',
      );
    const { data, error } = await auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: origin + '/auth/callback',
        queryParams: { prompt: 'select_account' },
        skipBrowserRedirect: true,
      },
    });
    if (error || !data?.url || !storage.has(key)) throw failed();
    const target = new URL(data.url);
    if (
      target.origin !== new URL(cfg.supabaseUrl).origin ||
      target.searchParams.get('code_challenge_method')?.toLowerCase() !== 's256'
    )
      throw failed();
    const value =
      (owner ? 'owner.' : 'customer.') + Buffer.from(storage.get(key)).toString('base64url');
    res.setHeader('Set-Cookie', [cookie(cfg, 'cs_google', value, 600)]);
    return ok(res, { url: target.href });
  }
  const { data, error } = await auth.exchangeCodeForSession(body.code);
  if (error || !data?.session) throw failed();
  if (owner) await acceptStaff(ctx, auth, data.session, true);
  sessionCookies(ctx, data.session, [clear]);
  return ok(res, { staff: owner });
}

async function recovery(ctx, auth, email) {
  const { cfg, supabase, res } = ctx;
  if (!cfg.supabaseServiceRoleKey || !cfg.organizationId)
    throw new HttpError(
      503,
      'Staff password recovery needs the server service key and cinema settings.',
    );
  const user = await findUser(supabase.admin.auth.admin, email);
  if (user) {
    const { data, error } = await supabase.admin
      .from('organization_members')
      .select('user_id,organizations!inner(active)')
      .eq('organization_id', cfg.organizationId)
      .eq('user_id', user.id)
      .is('revoked_at', null)
      .eq('organizations.active', true)
      .maybeSingle();
    if (error) throw new HttpError(503, 'Staff password recovery is unavailable.');
    if (data) {
      const result = await auth.resetPasswordForEmail(email);
      if (result.error) console.warn('Staff recovery email could not be sent.');
    }
  }
  // Never disclose whether an address is registered or invited.
  return ok(res, { accepted: true });
}
const totp = (user) => (user.factors || []).filter((f) => f.factor_type === 'totp');
const verified = (user) => totp(user).filter((f) => f.status === 'verified');

async function reset(ctx, auth, email, body) {
  if (typeof body.password !== 'string' || body.password.length < 12 || body.password.length > 128)
    throw new HttpError(400, 'Use a password with 12 to 128 characters.');
  const { data, error } = await auth.verifyOtp({
    email,
    token: validateCode(body.code),
    type: 'recovery',
  });
  if (error || !data?.session)
    throw new HttpError(400, 'Wrong or expired recovery code. Request a new code.');
  try {
    const client = ctx.supabase.client(data.session.access_token);
    if (!(await staffAccess(client, ctx.cfg.organizationId))) throw denied();
    const user = await auth.getUser();
    if (user.error || !user.data?.user) throw denied();
    const factors = verified(user.data.user);
    if (factors.length) {
      if (
        !/^\d{6}$/.test(body.authenticator || '') ||
        (await auth.mfa.challengeAndVerify({ factorId: factors[0].id, code: body.authenticator }))
          .error
      )
        throw new HttpError(
          400,
          'Authenticator verification failed. Request a new recovery code and include your authenticator code.',
        );
    }
    const result = await auth.updateUser({ password: body.password });
    if (result.error)
      throw new HttpError(
        400,
        'Password could not be changed. Request a new code and choose a different password.',
      );
  } finally {
    // A recovery session is never used for staff sign-in.
    await auth.signOut({ scope: 'local' });
  }
  return ok(ctx.res, { updated: true });
}

async function mfa(ctx, action, body) {
  const { cfg, req, res, supabase } = ctx;
  const token = tokenOf(req),
    refresh = refreshOf(req);
  if (!token || !refresh) throw expired();
  const auth = supabase.authClient();
  const { data, error } = await auth.setSession({ access_token: token, refresh_token: refresh });
  if (error || !data?.session || !data.user) throw expired();
  const access = await staffAccess(supabase.client(data.session.access_token), cfg.organizationId);
  if (!['owner', 'manager'].includes(access?.role) || !['mfa', 'ready'].includes(access.step))
    throw denied();
  if (data.session.access_token !== token) sessionCookies(ctx, data.session);
  const enrolled = verified(data.user);
  if (action === 'mfa') {
    if (enrolled.length)
      return ok(res, { factors: enrolled.map((f) => ({ id: f.id, name: f.friendly_name })) });
    if (access.step !== 'mfa') throw denied();
    const result = await auth.mfa.enroll({ factorType: 'totp', issuer: 'CineSeat' });
    if (result.error || !result.data?.totp?.qr_code)
      throw new HttpError(
        503,
        'Could not start setup. Check that authenticator enrollment is enabled.',
      );
    return ok(res, {
      factors: [{ id: result.data.id }],
      qr: result.data.totp.qr_code,
      uri: result.data.totp.uri,
    });
  }
  // Only an existing verified device may satisfy a challenge once set up.
  const factor = (enrolled.length ? enrolled : totp(data.user)).find((f) => f.id === body.factor);
  if (!factor) throw new HttpError(400, 'Authenticator setup expired. Start again.');
  const result = await auth.mfa.challengeAndVerify({
    factorId: factor.id,
    code: validateCode(body.code),
  });
  if (result.error || !result.data?.access_token || !result.data.refresh_token)
    throw new HttpError(400, 'Invalid authenticator code. Try the next code from your app.');
  sessionCookies(ctx, result.data);
  return ok(res, { verified: true });
}

async function signIn(ctx, action, body) {
  const { supabase, res } = ctx;
  if (action === 'google' || action === 'google-return') return google(ctx, action, body);
  if (action === 'mfa' || action === 'mfa-verify') return mfa(ctx, action, body);
  if (action === 'refresh') {
    const refresh = refreshOf(ctx.req);
    if (!refresh) throw expired();
    const { data, error } = await supabase.authClient().refreshSession({ refresh_token: refresh });
    if (error || !data?.session) {
      if (
        error?.status >= 500 ||
        error?.status === 429 ||
        error?.name === 'AuthRetryableFetchError'
      )
        throw new HttpError(503, 'Session service unavailable. Try again shortly.');
      sessionCookies(ctx, null);
      throw expired();
    }
    sessionCookies(ctx, data.session);
    return ok(res, { refreshed: true });
  }
  const email = emailOf(body);
  const auth = supabase.authClient();
  if (action === 'recovery') return recovery(ctx, auth, email);
  if (action === 'reset') return reset(ctx, auth, email, body);
  if (action === 'password') {
    if (!body.password || typeof body.password !== 'string' || body.password.length > 128)
      throw denied();
    const { data, error } = await auth.signInWithPassword({ email, password: body.password });
    if (error || !data?.session) throw denied();
    await acceptStaff(ctx, auth, data.session);
    sessionCookies(ctx, data.session);
    return ok(res, { ok: true });
  }
  if (body.staff) throw new HttpError(400, 'Use staff sign-in.');
  if (action === 'code') {
    const { error } = await auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    if (error)
      throw new HttpError(
        error.status === 429 ? 429 : 503,
        error.status === 429 ? 'Too many requests.' : 'Cannot send a sign-in email right now.',
      );
    return ok(res, { sent: true });
  }
  if (action !== 'verify') throw new HttpError(404, 'Not found.');
  const { data, error } = await auth.verifyOtp({
    email,
    token: validateCode(body.code),
    type: 'email',
  });
  if (error || !data?.session)
    throw new HttpError(400, 'Wrong or expired code. Request a new code.');
  sessionCookies(ctx, data.session);
  return ok(res, { ok: true });
}
module.exports = { signIn, sessionCookies };
