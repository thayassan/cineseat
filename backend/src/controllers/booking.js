const { ok, fail } = require('../utils/respond'),
  { readJson } = require('../middleware/security'),
  { tokenOf } = require('../middleware/auth');
exports.taken = async ({ res, url, supabase, cfg }) => {
  const show = url.searchParams.get('show');
  if (!show || !cfg.organizationId) return fail(res, 400, 'Bad show.');
  const { data, error } = await supabase.db.rpc('seat_availability', {
    p_org: cfg.organizationId,
    p_show: show,
  });
  if (error) return fail(res, 503, 'Seat availability is temporarily unavailable.');
  ok(res, { taken: data || [] });
};
exports.book = async ({ req, res, supabase }) => {
  const b = await readJson(req),
    token = tokenOf(req);
  if (!token) return fail(res, 401, 'Please sign in to book.');
  const c = supabase.client(token),
    { data, error } = await c.rpc('create_booking', {
      p_film_id: b.film,
      p_show_id: b.show,
      p_adult: b.adult,
      p_child: b.child,
      p_seat_ids: b.seats,
      p_email: b.email,
    });
  if (error)
    return fail(
      res,
      error.code === '23505' ? 409 : error.code === 'PGRST301' ? 401 : 400,
      ['23505', 'P0001'].includes(error.code) ? error.message : 'Unable to book this show.',
    );
  ok(res, data);
};
