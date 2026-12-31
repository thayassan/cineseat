const fs = require('fs'),
  path = require('path');
const file = path.join(__dirname, '../../.env');
if (fs.existsSync(file))
  for (const l of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = /^([A-Z_]+)=(.*)$/.exec(l.trim());
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
module.exports = (e = process.env) => {
  const bad = (m) => {
    throw new Error('Configuration error: ' + m);
  };
  const mode = e.NODE_ENV || 'development';
  if (!['development', 'test', 'production'].includes(mode)) bad('NODE_ENV');
  const prod = mode === 'production',
    port = Number(e.PORT || 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) bad('PORT');
  if (prod && (!e.SUPABASE_URL || !e.SUPABASE_ANON_KEY || !e.SUPABASE_SERVICE_ROLE_KEY))
    bad('SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are required');
  if (prod && !e.FRONTEND_ORIGINS) bad('FRONTEND_ORIGINS is required in production');
  const origins = (e.FRONTEND_ORIGINS || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const o of origins) {
    let u;
    try {
      u = new URL(o);
    } catch {
      bad('FRONTEND_ORIGINS');
    }
    if (u.origin !== o || (prod && u.protocol !== 'https:'))
      bad('FRONTEND_ORIGINS must be exact ' + (prod ? 'https ' : '') + 'origins');
  }
  const sameSite = e.COOKIE_SAMESITE || 'Lax';
  if (!['Lax', 'Strict', 'None'].includes(sameSite)) bad('COOKIE_SAMESITE');
  if (sameSite === 'None' && !prod) bad('COOKIE_SAMESITE=None needs production (HTTPS)');
  if (e.TMDB_KEY && !/^[a-f0-9]{32}$/i.test(e.TMDB_KEY))
    bad('TMDB_KEY must be the 32-character v3 key');
  const payhereEnabled = e.PAYHERE_ENABLED === '1';
  const planPrice = Number(e.CINEMA_MONTHLY_LKR || 0);
  if (!Number.isSafeInteger(planPrice) || planPrice < 0 || planPrice > 99999999)
    bad('CINEMA_MONTHLY_LKR');
  if (payhereEnabled) {
    if (!/^\d{4,16}$/.test(e.PAYHERE_MERCHANT_ID || '') || !e.PAYHERE_MERCHANT_SECRET?.trim())
      bad('PayHere credentials are required');
    if (e.PAYHERE_SANDBOX === '0' && !prod) bad('Live charges require production mode');
    for (const [key, path] of [
      ['RETURN', '/payment/return'],
      ['CANCEL', '/payment/cancel'],
      ['NOTIFY', '/api/payhere/notify'],
    ]) {
      let url;
      try {
        url = new URL(e['PAYHERE_' + key + '_URL']);
      } catch {
        bad('PAYHERE_' + key + '_URL');
      }
      if (
        url.pathname !== path ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        ((key === 'NOTIFY' || prod) && url.protocol !== 'https:') ||
        (key !== 'NOTIFY' && !origins.includes(url.origin))
      )
        bad('PAYHERE_' + key + '_URL');
    }
  }
  return {
    cinemaSignup: e.CINEMA_SIGNUP === '1',
    planPrice,
    payhereEnabled,
    prod,
    port,
    origins,
    sameSite,
    tmdbKey: e.TMDB_KEY || '',
    trustProxy: e.TRUST_PROXY === '1',
    dataDir: e.DATA_DIR || path.join(__dirname, '../../data'),
    supabaseUrl: e.SUPABASE_URL || '',
    supabaseAnonKey: e.SUPABASE_ANON_KEY || '',
    supabaseServiceRoleKey: e.SUPABASE_SERVICE_ROLE_KEY || '',
    organizationId: e.DEFAULT_ORGANIZATION_ID || '',
    payhereSandbox: e.PAYHERE_SANDBOX !== '0',
    payhereMerchantId: e.PAYHERE_MERCHANT_ID || '',
    payhereMerchantSecret: e.PAYHERE_MERCHANT_SECRET || '',
    payhereReturnUrl: e.PAYHERE_RETURN_URL || '',
    payhereCancelUrl: e.PAYHERE_CANCEL_URL || '',
    payhereNotifyUrl: e.PAYHERE_NOTIFY_URL || '',
  };
};
