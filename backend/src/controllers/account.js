const { signIn, sessionCookies } = require('../services/sign-in');
const { ok, fail } = require('../utils/respond');
const { readJson } = require('../middleware/security');
const { tokenOf } = require('../middleware/auth');

function preferences(p = {}) {
  const languages = ['English', 'Tamil', 'Sinhala', 'Hindi'];
  return {
    avatar:
      typeof p?.avatar === 'string' &&
      p.avatar.length < 60000 &&
      /^data:image\/webp;base64,UklGR[A-Za-z0-9+/]+=*$/.test(p.avatar)
        ? p.avatar
        : '',
    language: languages.slice(0, 3).includes(p?.language) ? p.language : 'English',
    movies: languages.filter((x) => Array.isArray(p?.movies) && p.movies.includes(x)),
    seat: ['Standard', 'Premium', 'Recliner', 'VIP'].includes(p?.seat) ? p.seat : '',
    reminders: p?.reminders === true,
    promotions: p?.promotions === true,
  };
}
module.exports = async (ctx, action) => {
  const { req, res, supabase } = ctx;
  const body = req.method === 'GET' ? {} : await readJson(req, action === 'update' ? 68000 : 5000);
  if (!['me', 'options', 'cancel', 'update', 'logout'].includes(action))
    return signIn(ctx, action, body);
  const token = tokenOf(req);
  const client = token ? supabase.client(token) : null;
  if (!client) return fail(res, 401, 'Please sign in.', { signedOut: true });
  const {
    data: { user },
    error: ue,
  } = await client.auth.getUser();
  if (ue || !user) return fail(res, 401, 'Please sign in.', { signedOut: true });
  if (body.expectedEmail && body.expectedEmail !== user.email)
    return fail(res, 409, 'Your account changed. Reload this page before continuing.');
  if (action === 'options') {
    if (!['request', 'withdraw', 'read'].includes(body.op))
      return fail(res, 400, 'Invalid account action.');
    const { data, error } = await client.rpc('account_options', {
      p_org: ctx.cfg.organizationId,
      op: body.op,
      args: { confirm: body.confirm },
    });
    if (error)
      return fail(
        res,
        409,
        error.code === 'P0001' ? error.message : 'Cannot load account controls.',
      );
    return ok(res, data);
  }
  if (action === 'cancel') {
    const { data, error } = await client.rpc('cinema_ticket', {
      p_org: ctx.cfg.organizationId,
      ref: String(body.code || ''),
      cmd: 'cancel',
      params: {},
    });
    if (error) return fail(res, 409, 'This booking cannot be cancelled.');
    return ok(res, data);
  }
  if (action === 'update') {
    const { error } = await client.from('profiles').upsert({
      id: user.id,
      ...(body.preferences ? { preferences: preferences(body.preferences) } : {}),
      name: String(body.name || '').slice(0, 60),
      mobile: String(body.mobile || '').slice(0, 15),
    });
    if (error) return fail(res, 400, error.message);
    return ok(res, { saved: true });
  }
  if (action === 'logout') {
    const admin = supabase.admin?.auth.admin || supabase.authClient().admin;
    const { error } = await admin.signOut(token, body.everywhere === true ? 'global' : 'local');
    if (error) return fail(res, 503, 'Could not sign out. Please try again.');
    sessionCookies(ctx, null);
    return ok(res, { signedOut: true });
  }
  const [{ data: p, error: profileError }, { data: bs, error: bookingError }] = await Promise.all([
    client.from('profiles').select('name,mobile,preferences').eq('id', user.id).maybeSingle(),
    client
      .from('bookings')
      .select(
        'code,email,total,created_at,status,payment_status,tender,shows(hall_id,show_date,starts_at,time_label,films(title)),booking_seats(seats(label))',
      )
      .eq('user_id', user.id)
      .eq('organization_id', ctx.cfg.organizationId)
      .order('created_at', { ascending: false }),
  ]);
  if (profileError || bookingError)
    return fail(res, 503, 'Cannot load your account. Please try again.');
  return ok(res, {
    email: user.email,
    verified: Boolean(user.email_confirmed_at),
    preferences: preferences(p?.preferences),
    authenticator:
      user.factors?.some((f) => f.factor_type === 'totp' && f.status === 'verified') || false,
    emailEnabled: require('../services/tickets').enabled(),
    name: p?.name || '',
    mobile: p?.mobile || '',
    bookings: (bs || []).map((b) => ({
      code: b.code,
      email: b.email,
      total: b.total,
      hallId: b.shows?.hall_id,
      film: b.shows?.films?.title || 'Cinema booking',
      status: b.status,
      starts: b.shows?.starts_at,
      payment: b.payment_status,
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
