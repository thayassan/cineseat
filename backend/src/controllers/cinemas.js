const { ok, HttpError } = require('../utils/respond');
const { tokenOf } = require('../middleware/auth');
const { readJson } = require('../middleware/security');

exports.select = async (ctx) => {
  const { cfg, url, supabase } = ctx;
  const slug = url.searchParams.get('cinema');
  url.searchParams.delete('cinema');
  if (slug !== null && !/^[a-z0-9][a-z0-9-]{0,62}$/.test(slug))
    throw new HttpError(400, 'Invalid cinema link.');
  if (
    slug === null &&
    ![
      '/api/tenant',
      '/api/catalog',
      '/api/taken',
      '/api/hold',
      '/api/book',
      '/api/payhere/checkout',
    ].includes(url.pathname)
  )
    return;
  if (slug === null && !cfg.organizationId) return;
  const { data, error } = await supabase.db.rpc('resolve_cinema', {
    p_slug: slug,
    p_default: cfg.organizationId || null,
  });
  if (error) throw new HttpError(503, 'Cannot load cinema details.');
  if (!data?.id) throw new HttpError(404, 'This cinema is unavailable. Choose another cinema.');
  // Never mutate the shared application configuration between requests.
  const matchesGateway =
    cfg.payhereEnabled && supabase.admin && data.mode === (cfg.payhereSandbox ? 'sandbox' : 'live');
  const salesMode = matchesGateway || ['demo', 'expired'].includes(data.mode) ? data.mode : 'off';
  ctx.cfg = { ...cfg, organizationId: data.id, cinemaSlug: data.slug, map3d: data.map3d !== false, salesMode };
};
exports.user = async ({ req, supabase }) => {
  const token = tokenOf(req);
  if (!token) throw new HttpError(401, 'Please sign in.');
  const client = supabase.client(token);
  const { data, error } = await client.auth.getUser();
  if (error || !data?.user) throw new HttpError(401, 'Please sign in.');
  if (!data.user.email_confirmed_at || !data.user.email)
    throw new HttpError(403, 'Verify your email to continue.');
  return { user: data.user, client };
};
exports.directory = async (ctx) => {
  const { req, res, cfg, supabase } = ctx;
  const token = tokenOf(req);
  const client = token ? supabase.client(token) : supabase.db;
  const { data, error } = await client.rpc('cinema_directory', {
    p_default: cfg.organizationId || null,
  });
  if (error)
    throw new HttpError(error.code?.startsWith('PGRST30') ? 401 : 503, 'Unable to load cinemas.');
  return ok(res, {
    cinemas: data,
    signup: !!(cfg.cinemaSignup && supabase.admin),
    monthly: cfg.payhereEnabled && !cfg.payhereSandbox && supabase.admin ? cfg.planPrice || null : null,
  });
};
exports.create = async (ctx) => {
  if (!ctx.cfg.cinemaSignup || !ctx.supabase.admin)
    throw new HttpError(503, 'New cinema registration is closed.');
  const { user } = await exports.user(ctx);
  const { name, slug } = await readJson(ctx.req);
  if (typeof name !== 'string' || typeof slug !== 'string')
    throw new HttpError(400, 'Enter a name and short link.');
  const { data, error } = await ctx.supabase.admin.rpc('open_cinema', {
    founder_id: user.id,
    label: name.trim(),
    handle: slug.trim().toLowerCase(),
  });
  if (error)
    throw new HttpError(
      error.code === '23505' ? 409 : 400,
      error.code === '23505'
        ? 'This link is taken or your account already started a cinema. Check My cinemas.'
        : 'Check the cinema name and short link.',
    );
  return ok(ctx.res, data);
};
