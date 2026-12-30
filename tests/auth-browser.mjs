import { chromium } from 'playwright';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

const origin = 'http://localhost:5173';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
test('sign-in forms, Google checkout return, resets, MFA, owner step-up, and counter idle lock', async (t) => {
  const browser = await chromium.launch({
    executablePath: existsSync(chrome) ? chrome : undefined,
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.name));
  const email = 'employee@example.invalid',
    password = randomUUID();
  const otp = () => String(randomInt(100000, 1000000));
  const googleCode = randomUUID(),
    factor = randomUUID();
  let role,
    staff,
    verified = false,
    sends = 0,
    recovery = 0,
    attempts = 0,
    sensitive = 0,
    refreshes = 0;
  await page.clock.install();
  await page.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname;
    if (url.hostname !== 'localhost') return route.abort();
    if (!path.startsWith('/api/')) {
      const file = path.startsWith('/src/') ? path : '/index.html';
      return route.fulfill({
        body: readFileSync('frontend/dist' + file),
        contentType: file.endsWith('.js')
          ? 'text/javascript'
          : file.endsWith('.css')
            ? 'text/css'
            : 'text/html',
      });
    }
    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'GET,POST',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 });
    const body = req.postDataJSON() || {};
    const ok = (data = {}) => route.fulfill({ headers, json: { success: true, data } });
    const fail = (status, error = 'Sign in', data = {}) =>
      route.fulfill({ headers, status, json: { success: false, error, data } });
    switch (path) {
      case '/api/catalog':
        return ok({
          films: [{ id: 'film', title: 'Matinee' }],
          shows: [{ id: 'show', film_id: 'film', hall_id: 'small', time_label: '6 PM' }],
        });
      case '/api/tenant':
        return ok();
      case '/api/hold':
        return ok({
          hold: 'sample',
          email,
          prices: { S: { adult: 100 }, P: { adult: 150 } },
          now: new Date(),
          expires: new Date(Date.now() + 300000),
          deadline: new Date(Date.now() + 600000),
        });
      case '/api/taken':
        return ok({ taken: [] });
      case '/api/account/refresh':
        refreshes++;
        return fail(401);
      case '/api/account/me':
        return role ? ok({ email, bookings: [] }) : fail(401);
      case '/api/account/code':
        sends++;
        return ok({ sent: true });
      case '/api/account/verify':
        return fail(400, 'Wrong or expired code.');
      case '/api/account/recovery':
        recovery++;
        return ok({ accepted: true });
      case '/api/account/reset':
        return body.password === password && body.code.length === 6 ? ok() : fail(400);
      case '/api/account/google':
        staff = body.staff;
        return ok({ url: origin + '/auth/callback?code=' + googleCode });
      case '/api/account/google-return':
        if (body.code !== googleCode) return fail(400);
        role = staff ? 'owner' : 'customer';
        verified = false;
        return ok({ staff });
      case '/api/account/password':
        if (body.password !== password)
          return fail(403, 'Check your sign-in details and staff invitation.');
        role = body.email.startsWith('counter') ? 'counter' : 'manager';
        verified = false;
        return ok();
      case '/api/account/mfa':
        return ok({
          factors: [{ id: factor }],
          qr:
            role === 'manager'
              ? 'data:image/svg+xml;utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>'
              : undefined,
        });
      case '/api/account/mfa-verify':
        attempts++;
        if (attempts === 1 || body.factor !== factor || body.code.length !== 6)
          return fail(400, 'Invalid authenticator code.');
        verified = true;
        return ok();
      case '/api/admin/access':
        if (!role) return fail(401);
        if (!verified && role !== 'counter') return fail(403, 'Complete sign-in.', { step: 'mfa' });
        return ok({ role, user_id: 'me' });
      case '/api/admin/dashboard':
        return ok({ items: [], today: 'Today' });
      case '/api/admin/security':
        if (req.method() === 'GET') return ok({ items: [{ role: 'counter', id: 'other', email }] });
        if (++sensitive === 1) return fail(403, 'Verify again.', { step: 'reauth' });
        return ok();
      case '/api/account/logout':
        role = null;
        return ok();
      default:
        return fail(404);
    }
  });
  const visit = (path) => page.goto(origin + path);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const input = (name, value) => page.locator('input[name="' + name + '"]').fill(value);
  const fits = async () =>
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await visit('/account');
  await input('email', email);
  await button('Send code').click();
  await page.locator('#resend').waitFor();
  await page.clock.fastForward(59000);
  assert.ok(await page.locator('#resend').isDisabled());
  await page.clock.fastForward(1100);
  await button('Resend code').dblclick();
  await page.waitForSelector('#resend:disabled');
  assert.equal(sends, 2);
  await input('code', otp());
  await button('Sign in').click();
  await page.getByText('Wrong or expired code.').waitFor();
  await fits();
  await button('Change email').click();
  await page.evaluate(() => {
    S = { show: 'show', film: 'film', seats: ['A1', 'A2'], adult: 2, child: 0 };
    sessionStorage.setItem('continue-checkout', 'yes');
    save();
  });
  await button('Continue with Google').click();
  await page.waitForURL('**/checkout');
  await page.getByText('2 of 2 seats A1, A2', { exact: false }).waitFor();
  await page.reload();
  await page.getByText('2 of 2 seats A1, A2', { exact: false }).waitFor();
  assert.ok(
    !(await page
      .evaluate(() => JSON.stringify(sessionStorage))
      .then((s) => s.includes(googleCode))),
  );
  await page.locator('.co-clock').waitFor();
  await page.clock.fastForward(301000);
  await page.getByRole('heading', { name: 'Seat reservation expired' }).waitFor();
  assert.equal(await button('Confirm (test booking)').count(), 0);
  role = null;
  await visit('/admin/login');
  await button('Set or reset password').click();
  await input('email', email);
  await button('Send recovery code').click();
  await input('code', otp());
  await input('password', password);
  await input('confirm', password);
  await fits();
  await button('Save password').click();
  await page.getByText(/Password saved/).waitFor();
  assert.equal(recovery, 1);
  await input('password', randomUUID());
  await button('Sign in').click();
  await page.getByText(/Check your sign-in details/).waitFor();
  await input('password', password);
  await button('Sign in').click();
  await page.locator('.factor img').waitFor();
  await fits();
  await input('code', otp());
  await button('Verify').click();
  await page.getByText('Invalid authenticator code.').waitFor();
  assert.equal(await page.locator('.desk').count(), 0);
  await input('code', otp());
  await button('Verify').click();
  await button('Toggle sidebar').click();
  await page.getByRole('link', { name: 'Films' }).waitFor();
  await button('Sign out').click();
  await page.setViewportSize({ width: 1280, height: 840 });
  await button('Continue with Google').click();
  await input('code', otp());
  await button('Verify').click();
  await page.getByRole('link', { name: 'Security' }).click();
  page.on('dialog', (d) => d.accept());
  await button('Suspend access').click();
  await page.locator('dialog.auth-card[open] input').fill(otp());
  await button('Verify').click();
  await page.getByText('Changes saved.').waitFor();
  assert.equal(sensitive, 2);
  await fits();
  await button('Sign out').click();
  await input('email', 'counter@example.invalid');
  await input('password', password);
  await button('Sign in').click();
  await page.getByRole('link', { name: 'Sales' }).waitFor();
  await page.clock.fastForward(1800001);
  await page.getByText(/workstation locked/).waitFor();
  assert.equal(await page.locator('.desk').count(), 0);
  const before = refreshes;
  await page.evaluate(() => Promise.all([call('me'), call('me')]));
  assert.equal(refreshes - before, 1);
  assert.deepEqual(errors, []);
});
