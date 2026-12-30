const booking = require('../controllers/booking'),
  account = require('../controllers/account'),
  films = require('../services/films'),
  { ok, HttpError } = require('../utils/respond');
const admin = require('../controllers/admin');
const payhere = require('../controllers/payhere');
const ticket = require('../controllers/ticket');
module.exports = async (ctx) => {
  const { req, res, url, cfg, limit } = ctx,
    route = req.method + ' ' + url.pathname;
  limit(cfg, req, 'all', 300, 60000);
  if (route === 'GET /api/health') return ok(res, { status: 'ok' });
  if (route === 'GET /api/tenant') {
    const { data, error } = await ctx.supabase.db.rpc('cinema_identity', {
      p_org: cfg.organizationId,
    });
    return ok(res, {
      organization: data || null,
      error: error ? 'Organization unavailable.' : null,
    });
  }
  if (route === 'GET /api/films') {
    const { data, error } = await ctx.supabase.db
      .from('films')
      .select('*')
      .eq('hidden', false)
      .eq('active', true)
      .eq('organization_id', cfg.organizationId);
    return ok(res, { films: error || (!data?.length && !cfg.prod) ? films.list() : data || [] });
  }
  const filmArt = /^GET \/api\/film-art\/([a-f0-9-]{36})$/.exec(route);
  if (filmArt && cfg.organizationId) {
    const params = { p_org: cfg.organizationId, asset: filmArt[1] };
    let { data } = await ctx.supabase.db.rpc('film_art', params);
    const token = require('../middleware/auth').tokenOf(req);
    if (!data && token) ({ data } = await ctx.supabase.client(token).rpc('film_art', params));
    if (!data) throw new HttpError(404, 'Image unavailable.');
    res.writeHead(200, {
      'Content-Type': 'image/webp',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.end(Buffer.from(data, 'base64'));
  }
  const artwork = /^GET \/api\/banners\/([a-f0-9-]{36})\/(desktop|mobile)$/.exec(route);
  if (artwork && cfg.organizationId) {
    const { data, error } = await ctx.supabase.db.rpc('active_banners', {
      p_org: cfg.organizationId,
      asset: artwork[1],
      portrait: artwork[2] === 'mobile',
    });
    if (error || !data) throw new HttpError(404, 'Banner unavailable.');
    res.writeHead(200, {
      'Content-Type': 'image/webp',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=60',
    });
    return res.end(Buffer.from(data, 'base64'));
  }
  if (route === 'GET /api/catalog') {
    const org = cfg.organizationId;
    if (!org) throw new HttpError(503, 'Configure the default cinema.');
    let fq = ctx.supabase.db.from('films').select('*').eq('hidden', false).eq('active', true),
      hq = ctx.supabase.db
        .from('halls')
        .select('id,name,rows,prices,cinema_name,specs')
        .eq('active', true),
      sq = ctx.supabase.db
        .from('shows')
        .select(
          'id,film_id,hall_id,show_date,time_label,audio,subtitles,format,fares,paused,sale_open,sale_close',
        )
        .eq('active', true)
        .eq('cancelled', false);
    if (org) {
      fq = fq.eq('organization_id', org);
      hq = hq.eq('organization_id', org);
      sq = sq.eq('organization_id', org);
    }
    const [{ data: fs, error: fe }, { data: hs, error: he }, { data: ss, error: se }, banners] =
      await Promise.all([fq, hq, sq, ctx.supabase.db.rpc('active_banners', { p_org: org })]);
    const dbFilms = fs || [];
    return ok(res, {
      films: fe || (!dbFilms.length && !cfg.prod) ? films.list() : dbFilms,
      banners: banners.data || [],
      halls: hs || [],
      shows: (ss || []).filter(
        (s) =>
          !s.paused &&
          (!s.sale_open || Date.parse(s.sale_open) <= Date.now()) &&
          (!s.sale_close || Date.parse(s.sale_close) > Date.now()),
      ),
      error: fe || he || se ? 'Catalogue is temporarily unavailable.' : null,
    });
  }
  if (route === 'GET /api/taken') return booking.taken(ctx);
  if (route === 'POST /api/book') {
    limit(cfg, req, 'book', 20, 600000);
    return booking.book(ctx);
  }
  if (route === 'POST /api/payhere/checkout') {
    limit(cfg, req, 'payhere', 20, 600000);
    return payhere.checkout(ctx);
  }
  if (req.method === 'GET' && url.pathname.startsWith('/api/ticket/'))
    return ticket(ctx, url.pathname.split('/').pop());
  if (url.pathname.startsWith('/api/admin/')) return admin(ctx);
  const a =
    /^(?:POST|GET) \/api\/account\/(code|verify|refresh|me|update|logout|cancel|google|google-return|password|recovery|reset|mfa|mfa-verify)$/.exec(
      route,
    );
  if (a) {
    if (req.method === 'GET' && a[1] !== 'me') throw new HttpError(405, 'Use POST.');
    if (
      [
        'code',
        'verify',
        'password',
        'recovery',
        'reset',
        'google',
        'google-return',
        'mfa',
        'mfa-verify',
      ].includes(a[1])
    )
      limit(cfg, req, 'auth-' + a[1], 15, 600000);
    return account(ctx, a[1]);
  }
  throw new HttpError(404, 'Not found.');
};
