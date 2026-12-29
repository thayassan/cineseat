const { createClient } = require('@supabase/supabase-js');
const { webcrypto } = require('node:crypto');
const { HttpError } = require('../utils/respond');
// Node 18 also needs Web Crypto for Supabase's S256 PKCE implementation.
globalThis.crypto ??= webcrypto;

module.exports = (cfg) => {
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
    const unavailable = () => {
      throw new HttpError(503, 'Supabase is not configured.');
    };
    return {
      client: unavailable,
      authClient: unavailable,
      db: { from: unavailable, rpc: unavailable },
    };
  }
  const options = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
  const create = (key, extra = {}) =>
    createClient(cfg.supabaseUrl, key, { auth: options, ...extra });
  return {
    admin: cfg.supabaseServiceRoleKey ? create(cfg.supabaseServiceRoleKey) : null,
    db: create(cfg.supabaseAnonKey),
    // Avoid redirecting to a raw provider error when Google isn't enabled yet.
    async googleEnabled() {
      try {
        const response = await fetch(new URL('/auth/v1/settings', cfg.supabaseUrl), {
          headers: { apikey: cfg.supabaseAnonKey },
          redirect: 'error',
          signal: AbortSignal.timeout(5000),
        });
        if (response.ok) return (await response.json()).external?.google === true;
      } catch {
        /* provider unavailable */
      }
      throw new HttpError(503, 'Cannot reach sign-in services. Try again shortly.');
    },
    // Auth state (including pending MFA and code verifiers) belongs to just one request.
    authClient(overrides = {}) {
      return create(cfg.supabaseAnonKey, { auth: { ...options, ...overrides } }).auth;
    },
    client(token) {
      return create(cfg.supabaseAnonKey, {
        global: { headers: { Authorization: 'Bearer ' + token } },
      });
    },
  };
};
