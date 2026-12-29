const { ok, fail } = require('../utils/respond'),
  { tokenOf } = require('../middleware/auth');
module.exports = async ({ req, res, supabase }, code) => {
  const token = tokenOf(req);
  if (!token) return fail(res, 401, 'Please sign in.', { signedOut: true });
  const { data: b, error } = await supabase
    .client(token)
    .rpc('customer_ticket', { p_code: decodeURIComponent(code) });
  if (error) return fail(res, error.code === 'PGRST301' ? 401 : 503, 'Cannot load ticket.');
  if (!b) return fail(res, 404, 'Ticket not found.');
  return ok(res, { ...b, film_title: b.film, show_date: b.date, show_time: b.time });
};
