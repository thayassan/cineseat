const { ok, fail } = require('../utils/respond'),
  { tokenOf } = require('../middleware/auth'),
  { readJson } = require('../middleware/security'),
  tickets = require('../services/tickets');
module.exports = async ({ req, res, supabase, cfg }, code) => {
  const token = tokenOf(req);
  if (!token) return fail(res, 401, 'Please sign in.', { signedOut: true });
  const client = supabase.client(token),
    ref = decodeURIComponent(code);
  const params = req.method === 'POST' ? await readJson(req) : {};
  const cmd = req.method === 'POST' ? params.cmd : 'read';
  if (cmd === 'email' && !tickets.enabled())
    return fail(res, 503, 'Ticket email is not configured.');
  const policy = cmd === 'policy';
  const { data, error } = policy
    ? await client.rpc('ticket_policy', { org_id: cfg.organizationId, settings: params })
    : await client.rpc('cinema_ticket', {
        p_org: cfg.organizationId,
        ref,
        cmd: cmd === 'pdf' ? 'read' : cmd,
        params,
      });
  if (error) {
    return fail(
      res,
      error.code === 'PGRST301' ? 401 : 409,
      error.code === 'P0001'
        ? error.message
        : 'Ticket unavailable. Refresh and check your booking.',
    );
  }
  if (cmd === 'pdf') {
    if (!['paid', 'confirmed'].includes(data.status))
      return fail(res, 409, 'This ticket is no longer active.');
    return ok(res, { pdf: (await tickets.pdf(data)).toString('base64') });
  }
  return ok(res, {
    ...data,
    address:
      data.cinemaSlug && data.cinemaSlug !== 'default-cinema'
        ? data.cinema
        : process.env.CINEMA_ADDRESS,
    support: process.env.CINEMA_SUPPORT,
    emailEnabled: tickets.enabled(),
    film_title: data.film,
    show_date: data.date,
    show_time: data.time,
  });
};
