const { HttpError } = require('../utils/respond');

async function staffAccess(client, org) {
  if (!org) throw new HttpError(503, 'Configure the default cinema.');
  const { data, error } = await client.rpc('staff_assurance', { p_org: org });
  if (error) throw new HttpError(503, 'Cannot check staff access. Check the cinema migrations.');
  return data;
}

function requireStaff(access, roles, operation) {
  if (!roles.includes(access?.role)) throw new HttpError(403, 'Access denied.');
  if (access.step !== 'ready') {
    const step = ['signin', 'expired', 'mfa'].includes(access.step) ? access.step : 'signin';
    throw new HttpError(403, 'Complete staff sign-in to continue.', { step });
  }
  if (['membership', 'security_change', 'export'].includes(operation) && !access.fresh)
    throw new HttpError(403, 'Verify your authenticator again to continue.', { step: 'reauth' });
}
module.exports = { staffAccess, requireStaff };
