const config = require('../src/config/env');
const { ensureUser } = require('../src/services/directory');
const { createClient } = require('@supabase/supabase-js');

function emails(env) {
  if (
    !['development', 'test'].includes((env.NODE_ENV || 'development').trim().toLowerCase()) ||
    [env.VERCEL_ENV, env.RENDER_SERVICE_ID && 'production'].includes('production')
  ) {
    throw new Error('Test seeding is disabled in production.');
  }
  const addresses = ['owner', 'manager', 'counter', 'customer'].map((role) => {
    const key = role.toUpperCase() + '_TEST_EMAIL';
    const email = env[key]?.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new Error('Set ' + key + ' in backend/.env.');
    return email;
  });
  if (new Set(addresses).size !== addresses.length)
    throw new Error('Use four different email addresses.');
  return addresses;
}

async function seed(env, makeClient = createClient) {
  const addresses = emails(env);
  const cfg = config(env);
  if (!cfg.supabaseUrl || !cfg.supabaseServiceRoleKey || !cfg.organizationId)
    throw new Error(
      'Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and DEFAULT_ORGANIZATION_ID in backend/.env.',
    );
  const db = makeClient(cfg.supabaseUrl, cfg.supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: org, error } = await db
    .from('organizations')
    .select('id')
    .eq('id', cfg.organizationId)
    .eq('active', true)
    .maybeSingle();
  if (error || !org) throw new Error('Could not find the active default cinema.');
  const ids = [];
  for (const email of addresses) ids.push((await ensureUser(db.auth.admin, email)).id);
  const result = await db.rpc('seed_cinema', { p_org: org.id, p_users: ids });
  if (result.error)
    throw new Error(
      result.error.code === 'P0001'
        ? 'Check for conflicting staff memberships or sample data. Use separate test accounts.'
        : 'Could not seed the cinema. Check the service key and migrations.',
    );
}
module.exports = { seed, emails };
if (require.main === module)
  seed(process.env)
    .then(() => console.log('Test accounts and today’s programme are ready. Sign in by email.'))
    .catch((err) => {
      console.error(
        err.name === 'Error' && !/https?:|@/.test(err.message)
          ? err.message
          : 'Seed failed. Check your development settings.',
      );
      process.exitCode = 1;
    });
