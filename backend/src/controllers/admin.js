const { ensureUser } = require('../services/directory');
const { ok, HttpError } = require('../utils/respond');
const { readJson } = require('../middleware/security');
const { tokenOf } = require('../middleware/auth');

const staff = ['owner', 'manager', 'counter'],
  management = ['owner', 'manager'],
  owners = ['owner'];
// Resource and method pairs are explicit. Only these RPCs can be reached.
const routes = {
  'GET staff': [owners, 'own_cinema', 'staff'],
  'POST staff': [owners, 'own_cinema', 'membership', 'id action email role'],
  'GET settings': [owners, 'own_cinema', 'settings'],
  'POST settings': [owners, 'own_cinema', 'save_settings', 'name default_language'],
  'GET branding': [owners, 'own_cinema', 'branding'],
  'POST branding': [owners, 'own_cinema', 'save_branding', 'logo_url primary_color secondary_color'],
  'GET security': [owners, 'own_cinema', 'security'],
  'POST security': [owners, 'own_cinema', 'security_change', 'action id'],
  'GET data-export': [owners, 'own_cinema', 'data-export'],
  'POST data-export': [owners, 'own_cinema', 'export', 'dataset'],
  'GET films': [management, 'manage_cinema', 'films'],
  'POST films': [
    management,
    'manage_cinema',
    'film',
    'action id title genre language runtime about poster',
  ],
  'GET halls': [management, 'manage_cinema', 'halls'],
  'POST halls': [management, 'manage_cinema', 'hall', 'action id name rows'],
  'GET shows': [management, 'manage_cinema', 'shows'],
  'POST shows': [management, 'manage_cinema', 'show', 'action id film hall date time duration'],
  'GET pricing': [management, 'manage_cinema', 'pricing'],
  'POST pricing': [management, 'manage_cinema', 'price', 'id Sadult Schild Padult Pchild'],
  'GET customers': [management, 'manage_cinema', 'customers'],
  'GET reports': [management, 'manage_cinema', 'reports', 'from to'],
  'GET audit-logs': [management, 'manage_cinema', 'audit-logs'],
  'POST cancel': [management, 'manage_cinema', 'cancel', 'id'],
  'GET access': [staff],
  'GET dashboard': [staff, 'desk', 'dashboard'],
  'GET bookings': [staff, 'desk', 'bookings', 'q'],
  'GET sales': [['counter'], 'desk', 'sales'],
  'POST sales': [['counter'], 'desk', 'sell', 'show adult child seats name phone method request'],
  'POST validate': [staff, 'desk', 'validate', 'code'],
  'POST checkin': [staff, 'desk', 'checkin', 'code'],
};

async function guard(ctx, roles) {
  const token = tokenOf(ctx.req);
  if (!token) throw new HttpError(401, 'Please sign in.', { signedOut: true });
  const client = ctx.supabase.client(token);
  const {
    data: { user },
    error,
  } = await client.auth.getUser();
  if (error || !user) throw new HttpError(401, 'Please sign in.', { signedOut: true });
  const org = ctx.cfg.organizationId;
  if (!org) throw new HttpError(503, 'Configure the default cinema.');
  const member = await client
    .from('organization_members')
    .select('role,organizations!inner(active)')
    .eq('user_id', user.id)
    .eq('organization_id', org)
    .is('revoked_at', null)
    .eq('organizations.active', true)
    .maybeSingle();
  if (member.error) throw new HttpError(503, 'Cannot load staff access. Check the cinema migrations.');
  if (!roles.includes(member.data?.role)) throw new HttpError(403, 'Access denied.');
  return { client, org, user, role: member.data.role };
}
function validate(op, args, fields) {
  if (Object.keys(args).some((key) => !fields.split(' ').includes(key)))
    throw new HttpError(400, 'Unsupported field.');
  if (op === 'bookings')
    args.q = String(args.q || '')
      .trim()
      .replace(/[^\p{L}\p{N}@.+ _-]/gu, '')
      .slice(0, 100);
  if (
    op === 'sell' &&
    (!Array.isArray(args.seats) ||
      args.seats.length < 1 ||
      args.seats.length > 8 ||
      new Set(args.seats).size !== args.seats.length ||
      !args.seats.every((v) => /^[A-Z]\d{1,2}$/.test(v)) ||
      ![args.adult, args.child].every((n) => Number.isInteger(n) && n >= 0) ||
      args.adult + args.child !== args.seats.length ||
      !['cash', 'card'].includes(args.method) ||
      !/^[a-f0-9-]{36}$/i.test(args.request) ||
      !/^[\d+() -]{0,24}$/.test(args.phone || ''))
  )
    throw new HttpError(400, 'Check the seats, ticket counts and payment record.');
}

module.exports = async (ctx) => {
  const { req, res, url } = ctx;
  const route = routes[req.method + ' ' + url.pathname.slice('/api/admin/'.length)];
  if (!route) throw new HttpError(405, 'Unsupported admin operation.');
  const [roles, fn, op, fields = ''] = route;
  const { client, org, user, role } = await guard(ctx, roles);
  if (!fn) return ok(res, { role, organization_id: org, user_id: user.id });
  const args = req.method === 'GET' ? Object.fromEntries(url.searchParams) : await readJson(req);
  validate(op, args, fields);
  if (op === 'membership' && args.action === 'invite') {
    args.email = String(args.email || '')
      .trim()
      .toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(args.email) || !staff.includes(args.role))
      throw new HttpError(400, 'Check the staff email and role.');
    if (!ctx.cfg.supabaseServiceRoleKey)
      throw new HttpError(503, 'Configure the server service key to add staff.');
    ctx.limit(ctx.cfg, req, 'staff-invite', 15, 600000);
    try {
      await ensureUser(ctx.supabase.admin.auth.admin, args.email);
    } catch {
      throw new HttpError(503, 'Could not prepare this email account. Check the Auth directory.');
    }
  }
  const { data, error } = await client.rpc(fn, { p_org: org, op, args });
  if (error) {
    if (error.code === '42501') throw new HttpError(403, 'Access denied.');
    if (['P0001', '23505', '23P01'].includes(error.code))
      throw new HttpError(
        409,
        error.code === '23505' ? 'Already reserved. Refresh availability and try again.' : error.message,
      );
    if (/^22|^23/.test(error.code)) throw new HttpError(400, 'Check the information entered.');
    throw new HttpError(503, 'Unable to load or save cinema data. Try again.');
  }
  return ok(res, data);
};
module.exports.routes = routes;
