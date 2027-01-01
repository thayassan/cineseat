const { staffAccess, requireStaff } = require('../services/staff-access');
const { ensureUser } = require('../services/directory');
const { ok, HttpError } = require('../utils/respond');
const { readJson } = require('../middleware/security');
const { tokenOf } = require('../middleware/auth');

const staff = ['owner', 'manager', 'counter'],
  management = ['owner', 'manager'],
  owners = ['owner'];
// Resource and method pairs are explicit. Only these RPCs can be reached.
const routes = {
  'GET subscription': [owners, 'cinema_business', 'subscription'],
  'POST subscription': [owners, 'cinema_business', 'listing', 'listed'],
  'GET billing': [owners, 'cinema_business', 'billing'],
  'GET staff': [owners, 'own_cinema', 'staff'],
  'POST staff': [owners, 'own_cinema', 'membership', 'id action email role'],
  'GET settings': [owners, 'own_cinema', 'settings'],
  'POST settings': [owners, 'own_cinema', 'save_settings', 'name default_language'],
  'GET branding': [owners, 'own_cinema', 'branding'],
  'POST branding': [
    owners,
    'own_cinema',
    'save_branding',
    'logo_url primary_color secondary_color',
  ],
  'GET closures': [owners, 'account_options', 'requests'],
  'GET security': [owners, 'own_cinema', 'security'],
  'POST security': [owners, 'own_cinema', 'security_change', 'action id'],
  'GET data-export': [owners, 'own_cinema', 'data-export'],
  'POST data-export': [owners, 'own_cinema', 'export', 'dataset'],
  'POST banner-mode': [management, 'banner_mode', 'set_mode', 'mode'],
  'GET banner-mode': [management, 'banner_mode', 'read', ''],
  'GET banners': [management, 'edit_banners', 'banners', 'id'],
  'POST banners': [
    management,
    'edit_banners',
    'save_banner',
    'id enabled starts ends priority seconds desktop mobile',
  ],
  'GET tmdb': [management, 'tmdb', 'lookup', 'q id feed'],
  'GET films': [management, 'manage_cinema', 'films'],
  'POST films': [
    management,
    'manage_cinema',
    'film',
    'action id title genre language runtime about poster image tmdb_id original_title director cast released trailer certificate publication poster_upload image_upload',
  ],
  'GET halls': [management, 'manage_cinema', 'halls'],
  'POST halls': [
    management,
    'manage_cinema',
    'hall',
    'action id name rows effective specs prices from until seat reason replacement show code block',
  ],
  'GET shows': [management, 'manage_cinema', 'shows', 'id'],
  'POST shows': [
    management,
    'manage_cinema',
    'show',
    'action id film hall date time duration audio subtitles format slots fares version destination booking seats accepted reason open close destinationVersion contact task onlineMinutes counterMinutes',
  ],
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
  'POST maintenance': [['counter'], 'manage_cinema', 'hall', 'id from until seat reason'],
  'POST sales': [['counter'], 'desk', 'sell', 'show adult child seats name phone method request'],
  'POST validate': [staff, 'desk', 'validate', 'code'],
  'POST checkin': [staff, 'desk', 'checkin', 'code'],
};

async function guard(ctx, roles, op) {
  const token = tokenOf(ctx.req);
  if (!token) throw new HttpError(401, 'Please sign in.', { signedOut: true });
  const client = ctx.supabase.client(token);
  const {
    data: { user },
    error,
  } = await client.auth.getUser();
  if (error || !user) throw new HttpError(401, 'Please sign in.', { signedOut: true });
  const org = ctx.cfg.organizationId;
  const access = await staffAccess(client, org);
  requireStaff(access, roles, op);
  return { client, org, user, role: access.role, access };
}
function validate(op, args, fields) {
  if (Object.keys(args).some((key) => !fields.split(' ').includes(key)))
    throw new HttpError(400, 'Unsupported field.');
  if (op === 'save_banner' || op === 'film') {
    for (const side of op === 'film' ? ['poster_upload', 'image_upload'] : ['desktop', 'mobile']) {
      const value = args[side];
      if (value === undefined || value === '') continue;
      const image = typeof value === 'string' && Buffer.from(value, 'base64');
      if (
        !image ||
        image.toString('ascii', 0, 4) !== 'RIFF' ||
        image.toString('ascii', 8, 12) !== 'WEBP' ||
        image.readUInt32LE(4) !== image.length - 8
      )
        throw new HttpError(400, 'Use valid WebP artwork.');
    }
  }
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
  const { client, org, user, role, access } = await guard(ctx, roles, op);
  if (!fn) return ok(res, { role, organization_id: org, user_id: user.id, platform: access.platform, planNotice: access.planNotice });
  const args =
    req.method === 'GET'
      ? Object.fromEntries(url.searchParams)
      : await readJson(
          req,
          op === 'save_banner'
            ? 705000
            : op === 'film'
              ? 720000
              : op === 'show'
                ? 120000
                : op === 'hall'
                  ? 16000
                  : 5000,
        );
  validate(op, args, fields);
  if (url.pathname === '/api/admin/maintenance') args.action = 'request';
  if (fn === 'tmdb') {
    const { q, id, feed } = args;
    if (
      Object.keys(args).length !== 1 ||
      !(
        require('../services/tmdb').feeds.includes(feed) ||
        (id === undefined && q?.trim().length >= 2 && q.length <= 120) ||
        (q === undefined && /^[1-9][0-9]{0,9}$/.test(id))
      )
    )
      throw new HttpError(400, 'Enter a film title or movie ID.');
    ctx.limit(ctx.cfg, req, 'movie-lookup', 90, 60000);
    try {
      if (ctx.cfg.tmdbKey)
        return ok(res, await require('../services/tmdb').lookup(ctx.cfg.tmdbKey, args));
    } catch {
      /* Never return provider URLs or credentials. */
    }
    throw new HttpError(503, 'TMDB unavailable. Retry or enter film details manually.');
  }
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
  const { data, error } = await client.rpc(
    op === 'film' && args.action === 'save' ? 'save_film_art' : fn,
    { p_org: org, op, args },
  );
  if (error) {
    if (error.code === '42501') throw new HttpError(403, 'Access denied.');
    if (['P0001', '23505', '23P01'].includes(error.code))
      throw new HttpError(
        409,
        error.code === '23505'
          ? op === 'film'
            ? 'This TMDB film already exists in your library.'
            : 'Already reserved. Refresh availability and try again.'
          : error.message,
      );
    if (/^22|^23/.test(error.code)) throw new HttpError(400, 'Check the information entered.');
    throw new HttpError(503, 'Unable to load or save cinema data. Try again.');
  }
  if (fn === 'cinema_business')
    return ok(res, {
      ...data,
      monthly: ctx.cfg.planPrice || null,
      gateway: ctx.cfg.payhereEnabled ? (ctx.cfg.payhereSandbox ? 'sandbox' : 'live') : null,
    });
  return ok(res, data);
};
module.exports.routes = routes;
