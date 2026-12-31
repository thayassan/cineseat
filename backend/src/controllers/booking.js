const { ok, fail } = require('../utils/respond'),
  { readJson } = require('../middleware/security'),
  { tokenOf } = require('../middleware/auth');
exports.taken = async ({ res, url, supabase, cfg }) => {
  const show = url.searchParams.get('show');
  if (!show || !cfg.organizationId) return fail(res, 400, 'Bad show.');
  if (['off', 'expired'].includes(cfg.salesMode)) return ok(res, { open: false, taken: [] });
  const { data, error } = await supabase.db.rpc('checkout_status', {
    p_org: cfg.organizationId,
    p_show: show,
  });
  if (error) return fail(res, 503, 'Seat availability is temporarily unavailable.');
  ok(res, data || { open: false, taken: [] });
};
exports.checkout = async ({ req, res, supabase, cfg }, confirm = false) => {
  const token = tokenOf(req);
  if (!token) return fail(res, 401, 'Sign in to reserve seats.');
  const args = await readJson(req);
  const dashboard = confirm === 'dashboard';
  const op = dashboard ? 'dashboard' : confirm ? 'confirm' : args.release ? 'release' : 'reserve';
  if (!cfg.organizationId || (!dashboard && (!args.show || (op !== 'reserve' && !args.hold))))
    return fail(res, 400, 'Return to checkout to reserve seats.');
  const mode = cfg.salesMode || 'demo';
  if (op !== 'release' && !dashboard && mode !== 'demo') {
    if (confirm || mode === 'off' || mode === 'expired')
      return fail(res, 409, 'Online sales are unavailable. Please contact the cinema.');
  }
  const { data, error } = await supabase
    .client(token)
    .rpc(confirm ? 'simulate' : 'checkout', { p_org: cfg.organizationId, op, args });
  if (error) {
    if (['PGRST301', 'PGRST303', '42501'].includes(error.code))
      return fail(res, 401, 'Please sign in.');
    if (['23505', 'P0001'].includes(error.code))
      return fail(
        res,
        409,
        error.code === '23505' ? 'A seat was just reserved. Choose again.' : error.message,
      );
    return fail(
      res,
      503,
      'Unable to verify this reservation. Check your bookings before retrying.',
    );
  }
  ok(res, op === 'reserve' ? { ...data, mode } : data);
};
