const { findUser } = require('../services/directory');
const { ok, fail } = require('../utils/respond'),
  { readJson } = require('../middleware/security'),
  { tokenOf } = require('../middleware/auth');
const cookie = (cfg, name, v, age) =>
  `${name}=${v || ''}; HttpOnly; Path=/; Max-Age=${age}; SameSite=${cfg.sameSite}${cfg.prod ? '; Secure' : ''}`;
const email = (v) =>
  String(v || '')
    .trim()
    .toLowerCase();
module.exports = async ({ req, res, cfg, supabase }, action) => {
  const body = req.method === 'GET' ? {} : await readJson(req),
    token = tokenOf(req),
    client = token ? supabase.client(token) : null;
  if (action === 'code') {
    const e = email(body.email);
    if (!/^\S+@\S+\.\S+$/.test(e)) return fail(res, 400, 'Enter a valid email.');
    if (body.staff) {
      let eligible = false;
      if (!cfg.supabaseServiceRoleKey)
        return fail(res, 503, 'Staff sign-in needs a server service key.');
      const invited = await findUser(supabase.admin.auth.admin, e);
      if (invited) {
        const { data: m } = await supabase.admin
          .from('organization_members')
          .select('user_id')
          .eq('user_id', invited.id)
          .eq('organization_id', cfg.organizationId)
          .is('revoked_at', null)
          .maybeSingle();
        eligible = Boolean(m);
      }
      if (!eligible) return ok(res, { sent: true });
      const { error } = await supabase.auth.auth.signInWithOtp({
        email: e,
        options: { shouldCreateUser: false },
      });
      if (error) return fail(res, 503, 'Cannot send a sign-in email right now.');
      return ok(res, { sent: true });
    }
    const { error } = await supabase.auth.auth.signInWithOtp({
      email: e,
      options: { shouldCreateUser: true },
    });
    if (error) return fail(res, 400, error.message);
    return ok(res, { sent: true });
  }
  if (action === 'verify') {
    const e = email(body.email),
      code = String(body.code || '').trim();
    if (!/^\d{6}$/.test(code)) return fail(res, 400, 'Enter the 6-digit code.');
    const { data, error } = await supabase.auth.auth.verifyOtp({ email: e, token: code, type: 'email' });
    if (error) return fail(res, 400, error.message);
    if (!data.session) return fail(res, 400, 'This code has expired. Request a new code.');
    res.setHeader('Set-Cookie', [
      cookie(cfg, 'sid', data.session.access_token, 604800),
      cookie(cfg, 'srefresh', data.session.refresh_token, 2592000),
    ]);
    return ok(res, { ok: true });
  }
  if (action === 'refresh') {
    const refresh = req.headers.cookie?.match(/(?:^|; )srefresh=([^;]+)/)?.[1];
    if (!refresh) return fail(res, 401, 'Please sign in.', { signedOut: true });
    const { data, error } = await supabase.auth.auth.refreshSession({ refresh_token: refresh });
    if (error || !data.session)
      return fail(res, 401, 'Session expired. Please sign in again.', { signedOut: true });
    res.setHeader('Set-Cookie', [
      cookie(cfg, 'sid', data.session.access_token, 604800),
      cookie(cfg, 'srefresh', data.session.refresh_token, 2592000),
    ]);
    return ok(res, { refreshed: true });
  }
  if (!client) return fail(res, 401, 'Please sign in.', { signedOut: true });
  const {
    data: { user },
    error: ue,
  } = await client.auth.getUser();
  if (ue || !user) return fail(res, 401, 'Please sign in.', { signedOut: true });
  if (action === 'cancel') {
    const { data, error } = await client.rpc('cancel_test_booking', { p_code: String(body.code || '') });
    if (error) return fail(res, 409, 'This booking cannot be cancelled.');
    return ok(res, data);
  }
  if (action === 'update') {
    const { error } = await client.from('profiles').upsert({
      id: user.id,
      name: String(body.name || '').slice(0, 60),
      mobile: String(body.mobile || '').slice(0, 15),
    });
    if (error) return fail(res, 400, error.message);
    return ok(res, { saved: true });
  }
  if (action === 'logout') {
    const { error } = await supabase.admin.auth.admin.signOut(token, 'local');
    if (error) return fail(res, 503, 'Could not sign out. Please try again.');
    res.setHeader('Set-Cookie', [cookie(cfg, 'sid', '', 0), cookie(cfg, 'srefresh', '', 0)]);
    return ok(res, { signedOut: true });
  }
  const [{ data: p, error: profileError }, { data: bs, error: bookingError }] = await Promise.all([
    client.from('profiles').select('name,mobile').eq('id', user.id).maybeSingle(),
    client
      .from('bookings')
      .select(
        'code,email,total,created_at,status,payment_status,tender,shows(show_date,starts_at,time_label,films(title)),booking_seats(seats(label))',
      )
      .eq('user_id', user.id)
      .order('created_at', { ascending: false }),
  ]);
  if (profileError || bookingError) return fail(res, 503, 'Cannot load your account. Please try again.');
  return ok(res, {
    email: user.email,
    name: p?.name || '',
    mobile: p?.mobile || '',
    bookings: (bs || []).map((b) => ({
      code: b.code,
      email: b.email,
      total: b.total,
      film: b.shows?.films?.title || 'Cinema booking',
      status: b.status,
      canCancel:
        b.status === 'confirmed' &&
        !b.tender &&
        b.payment_status === 'not_required' &&
        b.shows?.starts_at &&
        Date.parse(b.shows.starts_at) > Date.now(),
      date: b.shows?.show_date || b.created_at.slice(0, 10),
      time: b.shows?.time_label || '',
      seats: (b.booking_seats || []).map((s) => s.seats?.label),
    })),
  });
};
