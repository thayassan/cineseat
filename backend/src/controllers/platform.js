const { ok, HttpError } = require('../utils/respond');
const { user } = require('./cinemas');
const { readJson } = require('../middleware/security');
const mail = require('../services/plan-mail');
const operations = new Set([
  'approve',
  'reject',
  'archive',
  'restore',
  'pause',
  'resume',
  'assign',
  'package',
  'extend',
  'manual',
  'complimentary',
]);

module.exports = async function platform(ctx) {
  const { req, res, url } = ctx;
  const write = req.method === 'POST';
  if (!write && req.method !== 'GET') throw new HttpError(405, 'Unsupported operation.');
  if (url.search) throw new HttpError(400, 'Open the platform without a cinema parameter.');
  if (write) ctx.limit(ctx.cfg, req, 'platform-change', 30, 60000);
  const { client } = await user(ctx);
  const { action, ...args } = write ? await readJson(req) : {};
  if (
    write &&
    (!operations.has(action) || !Number.isInteger(args.revision) || typeof args.reason !== 'string')
  )
    throw new HttpError(400, 'Check the action, revision and reason.');
  // Always use the signed-in session. The database checks platform membership,
  // the current owner role and the age of the second factor on every change.
  const { data, error } = await client.rpc('platform_console', {
    op: write ? action : 'read',
    args,
  });
  if (error?.code === '42501') throw new HttpError(403, 'Super admin access required.');
  if (error?.code === 'P0001') throw new HttpError(409, error.message);
  if (/^(22|23)/.test(error?.code)) throw new HttpError(400, 'Check the plan limits and dates.');
  if (error || !data)
    throw new HttpError(503, 'Platform administration is unavailable. Please retry.');
  if (data.step) throw new HttpError(403, 'Complete super admin sign-in.', { step: data.step });
  return ok(
    res,
    write
      ? data
      : {
          ...data,
          mailEnabled: mail.enabled(),
          renewals: !!(ctx.cfg.payhereEnabled && ctx.cfg.planPrice && !ctx.cfg.payhereSandbox),
        },
  );
};
