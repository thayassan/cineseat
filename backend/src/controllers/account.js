const { signIn, sessionCookies } = require('../services/sign-in');
const { ok, fail } = require('../utils/respond');
const { readJson } = require('../middleware/security');
const { tokenOf } = require('../middleware/auth');

module.exports = async (ctx, action) => {
  const { req, res, supabase } = ctx;
  const body = req.method === 'GET' ? {} : await readJson(req);
  if (!['me', 'cancel', 'update', 'logout'].includes(action)) return signIn(ctx, action, body);
  const token = tokenOf(req);
  const client = token ? supabase.client(token) : null;
  if (!client) return fail(res, 401, 'Please sign in.', { signedOut: true });
  const {
    data: { user },
    error: ue,
  } = await client.auth.getUser();
  if (ue || !user) return fail(res, 401, 'Please sign in.', { signedOut: true });
  if (action === 'cancel') {
    const { data, error } = await client.rpc('cancel_test_booking', {
      p_code: String(body.code || ''),
    });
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
    const admin = supabase.admin?.auth.admin || supabase.authClient().admin;
    const { error } = await admin.signOut(token, 'local');
    if (error) return fail(res, 503, 'Could not sign out. Please try again.');
    sessionCookies(ctx, null);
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
  if (profileError || bookingError)
    return fail(res, 503, 'Cannot load your account. Please try again.');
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
